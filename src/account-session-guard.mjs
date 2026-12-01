export async function readAuthenticatedUserId(client) {
  if (!client?.auth || typeof client.auth.getSession !== "function") {
    throw new Error("Could not verify the current account session. Please sign in again.");
  }

  const result = await client.auth.getSession();
  if (result?.error) {
    throw new Error("Could not verify the current account session. Please sign in again.");
  }

  const userId = result?.data?.session?.user?.id ?? result?.data?.user?.id;
  if (typeof userId !== "string" || !userId.trim()) {
    throw new Error("Sign in to continue with private account data.");
  }
  return userId;
}

export async function assertAuthenticatedUserId(client, expectedUserId) {
  if (typeof expectedUserId !== "string" || !expectedUserId.trim()) {
    throw new Error("The account identity for this operation is missing. Nothing was exported.");
  }

  const actualUserId = await readAuthenticatedUserId(client);
  if (actualUserId !== expectedUserId) {
    throw new Error("The signed-in account changed during this operation. Nothing was exported. Sign in again and retry.");
  }
  return actualUserId;
}
