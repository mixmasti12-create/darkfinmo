export function createSourceEvidenceIdempotencyKey(scope: string, sourceUrl: string): Promise<string>;
export function assertEvidenceSourceIdentity(existingSourceUrl: string, requestedSourceUrl: string): true;
