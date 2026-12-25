import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'path';
import dts from 'vite-plugin-dts';

/**
 * 将提取的 CSS 内联为 JS 中的 <style> 注入。
 *
 * 必须做环境守卫：产物会在 Node / SSR 里被 import（单元测试、服务端渲染），
 * 那里没有 document，裸调 document.createElement 会让「导入即崩溃」，
 * 连带把引用方的一批测试直接跳过。
 */
function cssInjectedByJsPlugin(): Plugin {
  return {
    name: 'css-injected-by-js',
    enforce: 'post',
    generateBundle(_, bundle) {
      let cssContent = '';
      let cssFileName: string | null = null;
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'asset' && fileName.endsWith('.css')) {
          cssContent += (chunk as any).source;
          cssFileName = fileName;
        }
      }
      if (!cssContent || !cssFileName) return;

      for (const [, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && chunk.isEntry) {
          const injectCode =
            `(function(){`
            + `if(typeof document==="undefined")return;`
            + `var d=document;`
            + `if(!d.head)return;`
            + `var s=d.createElement("style");`
            + `s.textContent=${JSON.stringify(cssContent)};`
            + `d.head.appendChild(s);`
            + `})();`;
          (chunk as any).code += '\n' + injectCode;
          break;
        }
      }

      delete bundle[cssFileName];
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === 'build') {
    return {
      plugins: [
        dts({
          insertTypesEntry: true,
          outDir: 'dist/types',
          include: ['src/**/*.ts'],
        }),
        cssInjectedByJsPlugin(),
      ],
      build: {
        lib: {
          entry: resolve(__dirname, 'src/index.ts'),
          name: 'MarkdownRenderer',
          formats: ['es'],
          fileName: () => 'markdown-renderer.es.js',
        },
        cssCodeSplit: false,
      },
    };
  }

  return {
    root: resolve(__dirname, 'dev'),
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    server: {
      port: 8890,
    },
  };
});
