import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const exists = path => existsSync(new URL(path, root));

test('preinstalled dependency guide stays aligned with locked package versions and public entry paths', () => {
  const guide = read('docs/preinstalled-dependencies.md');
  const lock = JSON.parse(read('package-lock.json'));
  const expectedVersions = {
    'decimal.js': '10.6.0',
    'zod': '4.6.7',
    'react-hook-form': '7.93.0',
    '@hookform/resolvers': '7.0.16',
    '@tanstack/react-table': '9.3.1',
    'papaparse': '5.7.1',
    'exceljs': '4.4.0',
    '@tiptap/core': '3.35.2',
    '@tiptap/react': '3.35.2',
    '@dnd-kit/react': '0.5.4',
    '@dnd-kit/helpers': '0.5.4',
    '@base-ui/react': '1.9.0',
    'lucide-react': '1.89.0',
  };
  for (const [name, version] of Object.entries(expectedVersions)) {
    assert.equal(lock.packages[`node_modules/${name}`]?.version, version, `locked version changed: ${name}`);
    assert.ok(guide.includes(`${name}@${version}`), `guide must list exact locked version ${name}@${version}`);
  }

  const officialLinks = [
    'https://zod.dev/llms.txt',
    'https://react-hook-form.com/llms.txt',
    'https://tanstack.com/table/v9/llms.txt',
    'https://tiptap.dev/llms.txt',
    'https://dndkit.com/llms.txt',
    'https://base-ui.com/llms.txt',
    'https://ui.shadcn.com/llms.txt',
    'https://lucide.dev/llms.txt',
    'https://mikemcl.github.io/decimal.js/',
    'https://www.papaparse.com/docs',
    'https://raw.githubusercontent.com/exceljs/exceljs/master/README.md',
  ];
  for (const link of officialLinks) assert.ok(guide.includes(link), `missing official documentation link: ${link}`);

  const requiredEntries = [
    'components/office/form.tsx',
    'components/office/data-table.tsx',
    'components/office/rich-text-editor.tsx',
    'components/office/sortable-list.tsx',
    'components/office/export-button.tsx',
    'components/office/import-dialog.tsx',
    'lib/office/money.ts',
    'lib/office/table.ts',
    'lib/office/transfer.ts',
  ];
  for (const path of requiredEntries) assert.ok(exists(path), `documented public entry is missing: ${path}`);

  const localDocs = {
    'docs/dependencies/decimal.md': ['parseMoney', 'Decimal', 'https://mikemcl.github.io/decimal.js/'],
    'docs/dependencies/papaparse.md': ['parseCsv', 'exportCsv', 'https://www.papaparse.com/docs'],
    'docs/dependencies/exceljs.md': ['parseXlsx', 'exportXlsx', 'ExcelJS'],
  };
  for (const [path, terms] of Object.entries(localDocs)) {
    assert.ok(exists(path), `missing local dependency document: ${path}`);
    const content = read(path);
    for (const term of terms) assert.ok(content.includes(term), `${path} must mention ${term}`);
    assert.ok(guide.includes(path.replace('docs/', '')), `guide must link ${path}`);
  }

  const readme = read('README.md');
  const office = read('docs/office-capabilities.md');
  const sourceImport = read('docs/source-import.md');
  for (const text of [readme, office, sourceImport]) {
    assert.ok(text.includes('preinstalled-dependencies.md'), 'entry documents must link the preinstalled dependency guide');
  }
  for (const rule of ['必须优先', '不得在 `app/` 中', '旧应用', '官方文档', 'llms.txt']) {
    assert.ok(guide.includes(rule), `guide must state mandatory reuse/fallback rule: ${rule}`);
  }
});
