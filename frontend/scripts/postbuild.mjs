// onnxruntime-web's wasm is loaded from a CDN at runtime (ort.env.wasm.wasmPaths),
// so the copy Vite emits into dist is dead weight. Strip it to keep the deploy lean.
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist/assets';
let freed = 0;
try {
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.wasm')) {
      const p = join(dir, f);
      freed += statSync(p).size;
      rmSync(p);
      console.log('postbuild: removed', f);
    }
  }
  if (freed) console.log(`postbuild: freed ${(freed / 1e6).toFixed(1)} MB`);
} catch {
  /* nothing to strip */
}
