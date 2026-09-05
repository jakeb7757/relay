import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({plugins:[react()],publicDir:false,build:{outDir:'dist/client'},server:{proxy:{'/_matrix':'http://127.0.0.1:3000','/_synapse/client':'http://127.0.0.1:3000','/api':'http://127.0.0.1:3000'}}});
