export type Janela = { percentUsed: number; resetsAt?: string }
// lidoEm: quando o número foi lido (ms desde 1970); ausente em leituras antigas.
export type Consumo = { cinco: Janela | null; semana: Janela | null; lidoEm?: number }

declare module 'claude-code' {
  interface PluginState {
    'consumo-plano': { consumo: Consumo | null }
  }
}
