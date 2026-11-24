export async function logoutWithLocalCleanup(
  revoke: () => Promise<unknown>,
  clearLocalAuth: () => void,
): Promise<void> {
  try {
    await revoke();
  } finally {
    clearLocalAuth();
  }
}
