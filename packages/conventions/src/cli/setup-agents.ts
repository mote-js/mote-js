#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

import { composeAgents } from './helpers/agents-doc.js';
import { findPackageRoot } from './helpers/package-root.js';

const cwd = process.cwd();
const agentsOut = path.join(cwd, 'AGENTS.md');
const localRules = path.join(cwd, 'agents', 'RULES.md');
const toolingRoot = findPackageRoot(import.meta.url);
const toolingRules = path.join(toolingRoot, 'agents', 'RULES.md');

const toolingBody = fs.readFileSync(toolingRules, 'utf-8');
const localBody = fs.existsSync(localRules) ? fs.readFileSync(localRules, 'utf-8') : null;

fs.writeFileSync(agentsOut, composeAgents(toolingBody, localBody));
console.info(`Wrote ${agentsOut}`);
