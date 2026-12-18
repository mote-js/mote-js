/** Heading every generated `AGENTS.md` opens with; the shipped contract starts one level below it. */
const AGENTS_HEADING = '# AGENTS\n\n';

/**
 * Spells the generated document: the contract the package ships leads, the host's own rules follow when it
 * keeps any. Both bodies lose their trailing blank lines, so the join never leaves a run of them between
 * the two halves.
 * @param toolingBody Text of the `agents/RULES.md` the package ships.
 * @param localBody Text of the host's `agents/RULES.md`, `null` when the host keeps none.
 * @returns The finished `AGENTS.md` text.
 */
function composeAgents(toolingBody: string, localBody: null | string): string {
  const parts = [AGENTS_HEADING, toolingBody.trimEnd(), '\n'];
  if (localBody !== null) {
    parts.push('\n', localBody.trimEnd(), '\n');
  }
  return parts.join('');
}

export { composeAgents };
