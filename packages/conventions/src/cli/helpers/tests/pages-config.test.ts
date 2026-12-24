import { describe, expect, it } from 'vitest';

import { renderFrontMatter, yamlScalar } from '../pages-config.js';

describe('yamlScalar', () => {
  it('leaves a phrase that parses as a scalar bare', () => {
    expect(yamlScalar('posthtml-bem-linter')).toBe('posthtml-bem-linter');
    expect(yamlScalar('ESLint sorting rules for plain TS/JS modules')).toBe(
      'ESLint sorting rules for plain TS/JS modules',
    );
  });

  it('quotes a value whose colon would open a mapping', () => {
    expect(yamlScalar('ESLint plugin: sorting rules')).toBe('"ESLint plugin: sorting rules"');
    expect(yamlScalar('rules:')).toBe('"rules:"');
  });

  it('quotes an indicator-led value, a blank one and one ending in space', () => {
    expect(yamlScalar('- not a list item')).toBe('"- not a list item"');
    expect(yamlScalar('')).toBe('""');
    expect(yamlScalar('trailing ')).toBe('"trailing "');
  });
});

describe('renderFrontMatter', () => {
  it('writes the three keys Jekyll reads, ending the block with a newline', () => {
    expect(
      renderFrontMatter({ description: 'A linter', theme: 'jekyll-theme-cayman', title: 'posthtml-bem-linter' }),
    ).toBe('title: posthtml-bem-linter\ndescription: A linter\ntheme: jekyll-theme-cayman\n');
  });

  it('keeps the block parseable when the host description carries a colon', () => {
    expect(renderFrontMatter({ description: 'rules: order', theme: 'jekyll-theme-cayman', title: 'x' })).toBe(
      'title: x\ndescription: "rules: order"\ntheme: jekyll-theme-cayman\n',
    );
  });
});
