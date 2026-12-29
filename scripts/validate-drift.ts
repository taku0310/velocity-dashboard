// 使い方: npm run drift:validate -- <対象のリポジトリ> <記録のファイル（リポジトリからのパス）>
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { checkEvidence, parseRecord } from '../shared/drift';

const [repo, file] = process.argv.slice(2);

function validate(): string[] {
  if (!repo || !file) return ['使い方: npm run drift:validate -- <対象のリポジトリ> <記録のファイル>'];
  const read = (path: string) => {
    const full = join(repo, path);
    return existsSync(full) && statSync(full).isFile() ? readFileSync(full, 'utf8') : null;
  };
  const text = read(file);
  if (text === null) return [`${file} がありません`];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return [`JSON として読めません: ${(e as Error).message}`];
  }
  const result = parseRecord(value);
  if ('errors' in result) return result.errors;
  const { record } = result;
  const errors = checkEvidence(record, read);
  const expected = `docs/superpowers/drift/${basename(record.plan, '.md')}.json`;
  if (file !== expected) errors.push(`記録の置き場所は ${expected} にしてください`);
  for (const path of [record.plan, ...(record.spec ? [record.spec] : []), ...record.files]) {
    if (!existsSync(join(repo, path))) errors.push(`${path} がありません`);
  }
  return errors;
}

const errors = validate();
errors.forEach((e) => console.error(e));
if (errors.length === 0) console.log('合格');
process.exitCode = errors.length === 0 ? 0 : 1;
