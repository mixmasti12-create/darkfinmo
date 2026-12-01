export interface AccountSessionGuardClient {
  auth: {
    getSession(): Promise<{
      data?: { user?: { id?: string } | null } | null;
      error?: unknown;
    }>;
  };
}

export function readAuthenticatedUserId(client: AccountSessionGuardClient): Promise<string>;
export function assertAuthenticatedUserId(
  client: AccountSessionGuardClient,
  expectedUserId: string,
): Promise<string>;
