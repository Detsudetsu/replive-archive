import { defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
    worker:defineWorker({
        name: 'replive-archive',
        compatibilityDate: '2026-12-26',
    })
});
