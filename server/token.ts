import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// トークンは .env からだけ読む。ほかの道具のためにシェルに置いた GITHUB_TOKEN は使わない。
export const readToken = (path: string): string =>
  existsSync(path) ? parseEnv(readFileSync(path, 'utf8')).GITHUB_TOKEN ?? '' : '';
