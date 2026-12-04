/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Chart library behind ChartView: 'vela' (default) or 'lightweight'. */
  readonly VITE_CHART?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
