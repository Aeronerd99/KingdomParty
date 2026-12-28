import { createRequire } from 'node:module';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);

/** Files with fixed names, which the import map in index.html points to. */
const platform = {
  'platform/react': 'platform:react',
  'platform/jsx-runtime': 'platform:react/jsx-runtime',
  'platform/sdk': '@kingdom-party/sdk',
  'platform/sdk-client': '@kingdom-party/sdk/client',
  'platform/ui': '@kingdom-party/ui',
};

/** React is CommonJS, so its named exports have to be listed for the browser. */
function reactAsModule(): Plugin {
  const prefix = 'platform:';
  return {
    name: 'react-as-module',
    resolveId: (id) => (id.startsWith(prefix) ? `\0${id}` : null),
    load(id) {
      if (!id.startsWith(`\0${prefix}`)) return null;
      const name = id.slice(prefix.length + 1);
      const names = Object.keys(require(name) as object).filter((key) => /^[A-Za-z]\w*$/.test(key));
      return `import all from '${name}';\nexport default all;\nexport const { ${names.join(', ')} } = all;`;
    },
  };
}

export default defineConfig({
  plugins: [react(), reactAsModule()],
  build: {
    // The licenses of the libraries in the pages, served beside them.
    license: { fileName: 'licenses.md' },
    rolldownOptions: {
      input: { app: 'index.html', ...platform },
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: ({ name }) =>
          name.startsWith('platform/') ? '[name].js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
