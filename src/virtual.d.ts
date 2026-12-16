/** `public/audio/manifest.json`, bundled at build time (vite.config.ts). */
declare module "virtual:audio-manifest" {
  const manifest: {
    voice: string;
    clips: Record<string, { file: string; text: string }>;
  };
  export default manifest;
}
