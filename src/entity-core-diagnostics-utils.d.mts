export type DiagnosticStatus = "pass" | "fail" | "blocked" | "warning";
export interface DiagnosticAssessment { status: DiagnosticStatus; summary: string; branch?: string | null; commit?: string | null; resultCount?: number; retrievedAt?: string; }
export function assessBackendHealth(health: unknown): DiagnosticAssessment;
export function assessAuthenticationHealth(health: unknown): DiagnosticAssessment;
export function assessPersistenceHealth(health: unknown): DiagnosticAssessment;
export function assessResearchResponse(payload: unknown): DiagnosticAssessment;
export function assessVoiceSupport(capabilities: { speechSynthesis: boolean; speechRecognition: boolean }): DiagnosticAssessment;
