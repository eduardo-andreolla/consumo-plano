export type Janela = { percentUsed: number; resetsAt?: string }
export type Consumo = { cinco: Janela | null; semana: Janela | null }

declare module 'claude-code' {
  interface PluginState {
    'consumo-plano': { consumo: Consumo | null }
  }
}
