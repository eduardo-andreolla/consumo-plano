import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

import type { Consumo, Janela } from '../types'

const consumo = atom({ plugin: 'consumo-plano', key: 'consumo' } as const, null)

// Brasília não tem horário de verão desde 2019: UTC-3 fixo.
const BRT_MS = -3 * 60 * 60 * 1000
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

const dois = (n: number) => String(n).padStart(2, '0')
const brasilia = (ms: number) => new Date(ms + BRT_MS)

function mesmoDia(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  )
}

// "17h19" se for hoje, "amanhã 10h59", ou "dom 10h59".
function quando(iso: string | undefined, agoraMs: number): string {
  if (!iso) return ''
  const alvo = brasilia(new Date(iso).getTime())
  const agora = brasilia(agoraMs)
  const hora = `${dois(alvo.getUTCHours())}h${dois(alvo.getUTCMinutes())}`
  if (mesmoDia(alvo, agora)) return hora
  const amanha = brasilia(agoraMs + 24 * 60 * 60 * 1000)
  if (mesmoDia(alvo, amanha)) return `amanhã ${hora}`
  return `${DIAS[alvo.getUTCDay()]} ${hora}`
}

function deLimites(limites: SessionRateLimit[], lidoEm: number): Consumo | null {
  const pega = (kind: string): Janela | null => {
    const l = limites.find(x => x.kind === kind)
    return l ? { percentUsed: l.percentUsed, resetsAt: l.resetsAt } : null
  }
  const c: Consumo = { cinco: pega('five_hour'), semana: pega('seven_day'), lidoEm }
  return c.cinco || c.semana ? c : null
}

// "14:32:05" no horário de Brasília.
function horaCompleta(ms: number): string {
  const d = brasilia(ms)
  return `${dois(d.getUTCHours())}:${dois(d.getUTCMinutes())}:${dois(d.getUTCSeconds())}`
}

const LARGURA_BARRA = 10
const PARCIAIS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']

// Barra de 10 células com oitavos: 26% -> "██▌" + vazio.
function barra(pct: number): { cheia: string; vazia: string } {
  const oitavos = Math.round((Math.min(Math.max(pct, 0), 100) / 100) * LARGURA_BARRA * 8)
  const inteiros = Math.floor(oitavos / 8)
  const resto = oitavos % 8
  const cheia = '█'.repeat(inteiros) + (PARCIAIS[resto] ?? '')
  return { cheia, vazia: '░'.repeat(LARGURA_BARRA - cheia.length) }
}

// Verde até 50%, amarelo até 80%, vermelho acima.
const cor = (pct: number) => (pct >= 80 ? 'error' : pct >= 50 ? 'warning' : 'success')

type Linha = { rotulo: string; pct: number; quando: string }

function linhas(c: Consumo, agoraMs: number): Linha[] {
  const out: Linha[] = []
  const add = (rotulo: string, j: Janela | null) => {
    if (j) out.push({ rotulo, pct: j.percentUsed, quando: quando(j.resetsAt, agoraMs) })
  }
  add('5h ', c.cinco)
  add('Sem', c.semana)
  return out
}

const pctTexto = (pct: number) => `${String(Math.round(pct)).padStart(3)}%`

const URL_CONSUMO = 'https://api.anthropic.com/api/oauth/usage'
// Cada conversa olha a cada 10 s; só uma consulta a conta por vez (leitura dividida no $.store).
const INTERVALO_MS = 10_000
// Depois de "muitas requisições" (429) ou falha, ninguém consulta por 1 minuto.
const PAUSA_MS = 60_000
const CHAVE = 'ultima'

type JanelaApi = { utilization?: number | null; resets_at?: string | null } | null | undefined

// O que fica gravado para todas as conversas: quando foi a última consulta e o resultado.
type Ultima = { em: number; consumo: Consumo | null; pausaAte: number }

function daApi(j: JanelaApi): Janela | null {
  if (!j || typeof j.utilization !== 'number') return null
  return { percentUsed: j.utilization, resetsAt: j.resets_at ?? undefined }
}

function ehUltima(v: unknown): v is Ultima {
  return typeof v === 'object' && v !== null && typeof (v as Ultima).em === 'number'
}

// Consumo da conta inteira (CMD, outras conversas, Mac), direto do servidor.
// null quando não deu (sem login, 429, erro).
async function buscarConta($: EngineInterface): Promise<Consumo | null> {
  const lidoEm = await $.clock.now()
  const auth = await $.session.authorize()
  if (!auth) return null
  const r = await $.http.fetch(URL_CONSUMO, {
    auth: auth.handle,
    headers: { 'anthropic-beta': 'oauth-2025-04-20', 'content-type': 'application/json' },
    timeoutMs: 8_000,
  })
  if (!r.ok) return null
  const d = JSON.parse(r.text) as { five_hour?: JanelaApi; seven_day?: JanelaApi }
  const c: Consumo = { cinco: daApi(d.five_hour), semana: daApi(d.seven_day), lidoEm }
  return c.cinco || c.semana ? c : null
}

// true enquanto a leitura da conta (desta ou de outra conversa) está valendo; aí ela manda.
let contaOk = false

async function mostrar($: EngineInterface, c: Consumo | null): Promise<void> {
  contaOk = c !== null
  if (c) await update($, consumo, () => c)
}

async function atualizar($: EngineInterface): Promise<void> {
  try {
    const agora = await $.clock.now()
    const lido = await $.store.get(CHAVE, { isVersioned: true })
    const u = ehUltima(lido.value) ? lido.value : null

    // Outra conversa consultou há pouco, ou está em pausa: só usa o que ela gravou.
    if (u && (agora - u.em < INTERVALO_MS - 1_000 || agora < u.pausaAte)) {
      await mostrar($, u.consumo)
      return
    }

    // Reserva a vez; se outra conversa reservou junto, fica com a dela.
    const reserva: Ultima = { em: agora, consumo: u?.consumo ?? null, pausaAte: 0 }
    const { isSet } = await $.store.set(CHAVE, reserva, { ifVersion: lido.version })
    if (!isSet) return

    const c = await buscarConta($)
    const fim = await $.clock.now()
    const nova: Ultima = c
      ? { em: fim, consumo: c, pausaAte: 0 }
      : { em: fim, consumo: u?.consumo ?? null, pausaAte: fim + PAUSA_MS }
    await $.store.set(CHAVE, nova)
    await mostrar($, c ?? u?.consumo ?? null)
  } catch {
    // store ocupado ou rede fora: tenta de novo na próxima volta
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    try {
      const c = deLimites((await $.session.usage()).rateLimits, await $.clock.now())
      if (c) await update($, consumo, () => c)
    } catch {
      // sem leitura agora
    }
    void atualizar($)
    $.clock.every(INTERVALO_MS, () => {
      void atualizar($)
    })
    return r
  })

  on('session.measure', async ($, e, next) => {
    if (!contaOk) {
      const c = deLimites(e.rateLimits, await $.clock.now())
      if (c) await update($, consumo, () => c)
    }
    return next(e)
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    let c = await read($, consumo)
    if (!c) {
      try {
        c = deLimites((await $.session.usage()).rateLimits, await $.clock.now())
      } catch {
        c = null
      }
    }
    if (!c) return next(e)

    const agoraMs = await $.clock.now()
    const ls = linhas(c, agoraMs)
    if (ls.length === 0) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const max = e.props.maxColumns
    // rótulo(3) + espaço + barra(10) + espaço + "100%"(4)
    const baseLargura = 3 + 1 + LARGURA_BARRA + 1 + 4

    // Última linha: quando o número foi lido, no maior texto que couber.
    const lidoEm = c.lidoEm
    const textoRodape =
      lidoEm === undefined
        ? null
        : ([`atualizado às ${horaCompleta(lidoEm)}`, `às ${horaCompleta(lidoEm)}`, horaCompleta(lidoEm)].find(
            t => t.length <= max,
          ) ?? null)
    const rodape = textoRodape ? <Text dimColor>{textoRodape}</Text> : null

    const linhaBarra = (l: Linha, comHoraAoLado: boolean) => {
      const b = barra(l.pct)
      return (
        <Box key={l.rotulo} flexDirection="row">
          <Text dimColor>{`${l.rotulo} `}</Text>
          <Text color={cor(l.pct)}>{b.cheia}</Text>
          <Text color="inactive">{b.vazia}</Text>
          <Text>{` ${pctTexto(l.pct)}`}</Text>
          {comHoraAoLado && l.quando ? <Text dimColor>{` · renova ${l.quando}`}</Text> : null}
        </Box>
      )
    }

    // Cabe tudo numa linha: barra e horário lado a lado.
    const larguraUmaLinha = Math.max(
      ...ls.map(l => baseLargura + (l.quando ? ' · renova '.length + l.quando.length : 0)),
    )
    if (larguraUmaLinha <= max) {
      return (
        <Box flexDirection="column">
          {ls.map(l => linhaBarra(l, true))}
          {rodape}
        </Box>
      )
    }

    // Não cabe ao lado: o horário vai na linha de baixo de cada barra.
    if (baseLargura <= max) {
      const textoHora = (q: string) => {
        const longo = `    renova ${q}`
        if (longo.length <= max) return longo
        const medio = `renova ${q}`
        return medio.length <= max ? medio : q
      }
      return (
        <Box flexDirection="column">
          {ls.map(l => (
            <Box key={l.rotulo} flexDirection="column">
              {linhaBarra(l, false)}
              {l.quando ? <Text dimColor>{textoHora(l.quando)}</Text> : null}
            </Box>
          ))}
          {rodape}
        </Box>
      )
    }

    // Pouco espaço: só os percentuais, coloridos.
    const curto = ls.map(l => `${Math.round(l.pct)}%`).join(' · ')
    if (curto.length > max) return next(e)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          {ls.map((l, i) => (
            <Text key={l.rotulo} color={cor(l.pct)}>{`${i ? ' · ' : ''}${Math.round(l.pct)}%`}</Text>
          ))}
        </Box>
        {rodape}
      </Box>
    )
  })
}
