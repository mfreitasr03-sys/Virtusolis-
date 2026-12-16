/** Trava simples contra dois cliques duplicando o salvamento. */
export function createSubmitGuard() {
  let locked = false;
  return {
    tryAcquire(): boolean {
      if (locked) return false;
      locked = true;
      return true;
    },
    release(): void {
      locked = false;
    },
  };
}
