import { describe, expect, it } from 'vitest';

import { isRecord, mergeLayers, renderVscodeJson } from '../vscode-layer.js';

describe('mergeLayers', () => {
  it('lets the shared layer win a value and keeps what it does not name', () => {
    const merged = mergeLayers(
      { 'editor.formatOnSave': true, 'prettier.enable': false },
      { 'editor.formatOnSave': false, 'stylelint.validate': ['css'] },
    );

    expect(merged).toEqual({
      'editor.formatOnSave': true,
      'prettier.enable': false,
      'stylelint.validate': ['css'],
    });
  });

  it('merges nested objects key by key instead of replacing the block', () => {
    const merged = mergeLayers(
      { 'editor.codeActionsOnSave': { 'source.fixAll.biome': 'explicit' } },
      { 'editor.codeActionsOnSave': { 'source.fixAll.biome': 'never', 'source.sortImports': 'explicit' } },
    );

    expect(merged['editor.codeActionsOnSave']).toEqual({
      'source.fixAll.biome': 'explicit',
      'source.sortImports': 'explicit',
    });
  });

  it('unions string lists so a host adds languages without restating the shared ones', () => {
    const merged = mergeLayers(
      { 'eslint.validate': ['javascript', 'typescript'] },
      { 'eslint.validate': ['svelte', 'typescript'] },
    );

    expect(merged['eslint.validate']).toEqual(['javascript', 'typescript', 'svelte']);
  });

  it('leaves a list of anything but strings to the shared layer', () => {
    const merged = mergeLayers({ 'yaml.schemas': { a: 'b' } }, { 'yaml.schemas': ['a'] });

    expect(merged['yaml.schemas']).toEqual({ a: 'b' });
  });
});

describe('renderVscodeJson', () => {
  it('sorts keys at every depth, since Biome assists JSON keys into order', () => {
    const rendered = renderVscodeJson(
      {
        'editor.codeActionsOnSave': {
          'source.fixAll.biome': 'explicit',
          'source.fixAll.eslint': 'explicit',
        },
        'prettier.enable': false,
      },
      '\t',
    );

    expect(rendered).toBe(`{
\t"editor.codeActionsOnSave": {
\t\t"source.fixAll.biome": "explicit",
\t\t"source.fixAll.eslint": "explicit"
\t},
\t"prettier.enable": false
}
`);
  });

  it('keeps array order, which carries meaning for validation and recommendations', () => {
    const rendered = renderVscodeJson({ 'eslint.validate': ['typescript', 'javascript'] }, '\t');

    // The layout is `JSON.stringify`'s own — every list comes out one item per line, as the repository's
    // generated files carry it — so the invariant this case guards is the order of the items, not their line.
    const parsed = JSON.parse(rendered) as { 'eslint.validate': string[] };
    expect(parsed['eslint.validate']).toEqual(['typescript', 'javascript']);
  });

  it('honours the indentation the host file already uses', () => {
    const rendered = renderVscodeJson({ 'prettier.enable': false }, 2);

    expect(rendered).toBe('{\n  "prettier.enable": false\n}\n');
  });
});

describe('isRecord', () => {
  it('separates objects from arrays and scalars', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('settings')).toBe(false);
  });
});
