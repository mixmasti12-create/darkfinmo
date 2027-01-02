import { useState } from "react";
import { runWithTimeout } from "./async-operation-timeout.mjs";
import { createEntityChatConversation, createEntityChatMessage, deleteEntityChatConversation, loadEntityChatConversation, saveEntityChatConversation } from "./entity-chat-store";
import { authConfigured, neonClient } from "./auth-client";
import { assertAuthenticatedUserId, readAuthenticatedUserId } from "./account-session-guard.mjs";
import { assessAuthenticationHealth, assessBackendHealth, assessPersistenceHealth, assessResearchResponse, assessVoiceSupport, type DiagnosticStatus, type DiagnosticAssessment } from "./entity-core-diagnostics-utils.mjs";
import "./entity-core-diagnostics.css";

type DiagnosticItem = { id: string; label: string; status: DiagnosticStatus; summary: string; details?: string };
type DiagnosticRun = { finishedAt: string; browser: string; viewport: string; release: string; items: DiagnosticItem[] };
function statusLabel(status: DiagnosticStatus) { return status === "pass" ? "PASS" : status === "fail" ? "FAIL" : status === "warning" ? "WARNING" : "BLOCKED"; }
function safeBrowserStorage(): Storage | null { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } }

export function EntityCoreDiagnostics() {
  const [running,setRunning]=useState(false);
  const [run,setRun]=useState<DiagnosticRun|null>(null);
  const [error,setError]=useState("");
  const execute=async()=>{
    if(running)return;
    setRunning(true);setError("");
    const startedAt=new Date().toISOString();
    const items:DiagnosticItem[]=[];
    let release="Not reported";
    const add=(id:string,label:string,result:DiagnosticAssessment)=>{
      const details=[result.branch?"Branch: "+result.branch:"",result.commit?"Commit: "+result.commit:"",typeof result.resultCount==="number"?"Research records: "+result.resultCount:"",result.retrievedAt?"Retrieved: "+result.retrievedAt:""].filter(Boolean).join(" · ");
      items.push({id,label,status:result.status,summary:result.summary,details:details||undefined});
    };
    const addError=(id:string,label:string,cause:unknown)=>add(id,label,{status:"fail",summary:cause instanceof Error?cause.message:"The check could not complete."});
    try {
      const active=document.querySelector("#page-entity-core.page.active")!==null;
      const mount=document.querySelector("#entityCoreMount")!==null;
      const nav=document.querySelector('#sidebar .nav button[data-page="entity-core"]');
      add("entity-core-ui","Entity Core interface",{status:active&&mount&&nav?"pass":"fail",summary:active&&mount&&nav?"The Entity Core page and navigation mount are present.":"The Entity Core page is not mounted as expected."});

      const viewport=document.documentElement.clientWidth;
      const overflow=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-viewport;
      add("responsive-layout","Responsive layout",{status:overflow<=2?"pass":"fail",summary:overflow<=2?"No horizontal page overflow at the current device viewport.":"The page overflows horizontally by "+overflow+" pixels."});

      const storage=safeBrowserStorage();
      if(!storage)add("browser-storage","Browser local storage",{status:"fail",summary:"Local storage is unavailable or blocked."});
      else {
        const key="darkfinmo:device-diagnostic:"+(globalThis.crypto?.randomUUID?.()??Date.now().toString(36));
        try{storage.setItem(key,"ok");const matched=storage.getItem(key)==="ok";storage.removeItem(key);add("browser-storage","Browser local storage",{status:matched?"pass":"fail",summary:matched?"Temporary local-storage write, read and cleanup succeeded.":"Local-storage readback did not match."});}
        catch(cause){try{storage.removeItem(key);}catch{}addError("browser-storage","Browser local storage",cause);}
      }

      let tempId:string|null=null;
      try{
        const temporary=createEntityChatConversation();tempId=temporary.conversationId;temporary.title="DarkFinMo device diagnostic";
        temporary.messages.push(createEntityChatMessage({role:"assistant",content:"Temporary local persistence test. No user data.",status:"complete"}));
        await saveEntityChatConversation(temporary);
        const restored=await loadEntityChatConversation(temporary.conversationId);
        if(restored?.messages.length!==1||restored.messages[0]?.content!=="Temporary local persistence test. No user data.")throw new Error("IndexedDB readback did not match the temporary test record.");
        add("conversation-persistence","Local conversation persistence",{status:"pass",summary:"IndexedDB saved and reloaded a temporary conversation in this browser profile."});
      }catch(cause){addError("conversation-persistence","Local conversation persistence",cause);}
      finally{if(tempId){try{await deleteEntityChatConversation(tempId);}catch(cause){addError("conversation-cleanup","Diagnostic data cleanup",cause);}}}

      let health:Record<string,any>|null=null;
      try{
        const controller=new AbortController();
        const {response,payload}=await runWithTimeout(async()=>{
          const response=await fetch("/api/health?deviceDiagnostic="+encodeURIComponent(startedAt),{cache:"no-store",headers:{accept:"application/json"},credentials:"same-origin",signal:controller.signal});
          const payload=await response.json() as Record<string,any>;
          return {response,payload};
        },{timeoutMs:12_000,errorMessage:"Health check timed out after 12 seconds.",onTimeout:()=>controller.abort()});
        if(!response.ok)throw new Error("Health endpoint returned HTTP "+response.status+".");
        health=payload;
        add("backend-health","Application health",assessBackendHealth(health));
        if(typeof health.release?.commit==="string")release=health.release.commit;
      }catch(cause){addError("backend-health","Application health",cause);}

      try{
        const controller=new AbortController();
        const {response,payload}=await runWithTimeout(async()=>{
          const response=await fetch("/api/v1/intelligence/search",{method:"POST",cache:"no-store",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({query:"RBI repo rate",deviceDiagnostic:startedAt}),credentials:"same-origin",signal:controller.signal});
          const payload=await response.json();
          return {response,payload};
        },{timeoutMs:45_000,errorMessage:"Public research diagnostic timed out after 45 seconds.",onTimeout:()=>controller.abort()});
        if(!response.ok)throw new Error("Public research endpoint returned HTTP "+response.status+".");
        add("public-research","Finance & News research",assessResearchResponse(payload));
      }catch(cause){addError("public-research","Finance & News research",cause);}

      if(!health){
        add("authentication","Account authentication",{status:"blocked",summary:"Blocked because application health could not be checked."});
        add("account-chat-storage","Account conversation storage",{status:"blocked",summary:"Blocked because application health could not be checked."});
      }else{
        add("authentication-config","Authentication configuration",assessAuthenticationHealth(health));
        add("persistence-config","Persistence configuration",assessPersistenceHealth(health));
        if(!authConfigured||!neonClient){
          add("authentication","Signed-in account session",{status:"blocked",summary:"No Neon authentication client is configured in this deployment."});
          add("account-chat-storage","Account conversation storage",{status:"blocked",summary:"Account conversation storage requires authentication and migration 0014."});
        }else{
          try{
            const session=await neonClient.auth.getSession();
            if(session.error)throw new Error("The account session could not be checked.");
            if(!session.data?.session){
              add("authentication","Signed-in account session",{status:"blocked",summary:"Sign in to test account-scoped services."});
              add("account-chat-storage","Account conversation storage",{status:"blocked",summary:"Sign in to test account-scoped conversation storage."});
            }else{
              const userId=await readAuthenticatedUserId(neonClient);await assertAuthenticatedUserId(neonClient,userId);
              add("authentication","Signed-in account session",{status:"pass",summary:"The current browser session maps to one verified account identity."});
              const response=await neonClient.from("user_entity_chat_conversations").select("user_id,conversation_id").eq("user_id",userId).limit(1);
              await assertAuthenticatedUserId(neonClient,userId);
              if(response.error)add("account-chat-storage","Account conversation storage",{status:"blocked",summary:"The account session is valid, but the conversation table is unavailable. Confirm migration 0014."});
              else if((response.data??[]).some((row:{user_id:string})=>row.user_id!==userId))add("account-chat-storage","Account conversation storage",{status:"fail",summary:"The data service returned a record outside the current account."});
              else add("account-chat-storage","Account conversation storage",{status:"pass",summary:"The signed-in account can read its own conversation records."});
            }
          }catch(cause){addError("authentication","Signed-in account session",cause);add("account-chat-storage","Account conversation storage",{status:"blocked",summary:"The account session must pass before storage can be tested."});}
        }
      }

      add("voice","Voice capabilities",assessVoiceSupport({speechSynthesis:"speechSynthesis"in window,speechRecognition:"SpeechRecognition"in window||"webkitSpeechRecognition"in window}));
      add("browser-workers","Browser execution support",{status:typeof Worker!=="undefined"&&typeof indexedDB!=="undefined"?"pass":"warning",summary:typeof Worker!=="undefined"&&typeof indexedDB!=="undefined"?"Web Workers and IndexedDB are available for browser-local execution.":"One or more browser-local execution APIs are unavailable."});
      setRun({finishedAt:new Date().toISOString(),browser:navigator.userAgent.slice(0,220),viewport:window.innerWidth+" × "+window.innerHeight,release,items});
    }catch(cause){setError(cause instanceof Error?cause.message:"The diagnostic run failed unexpectedly.");}
    finally{setRunning(false);}
  };
  const pass=run?.items.filter(item=>item.status==="pass").length??0;
  const fail=run?.items.filter(item=>item.status==="fail").length??0;
  const blocked=run?.items.filter(item=>item.status==="blocked").length??0;
  const warnings=run?.items.filter(item=>item.status==="warning").length??0;
  return <details className="entity-core-diagnostics">
    <summary><span>Device & Website Diagnostics</span><small>Test this live website on the current device</small></summary>
    <div className="entity-core-diagnostics-body">
      <p>Runs read-only service checks and temporary browser-storage tests in this browser. Diagnostic records are not uploaded. The account check only reads conversation metadata belonging to the signed-in account.</p>
      <button type="button" className="btn" onClick={()=>void execute()} disabled={running}>{running?"Running device checks…":"Run device check"}</button>
      {error?<p className="entity-core-diagnostics-error" role="alert">{error}</p>:null}
      {run?<section className="entity-core-diagnostics-results" aria-live="polite">
        <div className="entity-core-diagnostics-summary"><strong>{pass} passed</strong><span>{fail} failed</span><span>{blocked} blocked</span><span>{warnings} warnings</span></div>
        <small>Checked {new Date(run.finishedAt).toLocaleString()} · Viewport {run.viewport}</small><small>Release commit {run.release}</small>
        <div className="entity-core-diagnostics-list">{run.items.map(item=><article key={item.id} className={"entity-core-diagnostic-item is-"+item.status}>
          <div><strong>{item.label}</strong><span className={"entity-core-diagnostic-status is-"+item.status}>{statusLabel(item.status)}</span></div>
          <p>{item.summary}</p>{item.details?<small>{item.details}</small>:null}
        </article>)}</div>
      </section>:null}
    </div>
  </details>;
}
