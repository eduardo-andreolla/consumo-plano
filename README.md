# consumo-plano

Mod para o Claude Code que mostra, à direita da caixa de mensagem, quanto do seu plano do Claude você já usou: a janela de 5 horas e a semanal, cada uma com uma barra colorida, a porcentagem e a hora em que renova, e a hora da última leitura.

```
5h   ██▋░░░░░░░   26% · renova 17h19
Sem  █████▌░░░░   55% · renova dom 10h59
atualizado às 14:32:05
```

- **Cores:** verde até 50%, amarelo até 80%, vermelho acima.
- **Conta inteira, quase em tempo real:** a cada 10 segundos lê o consumo da conta (o mesmo número que o Claude mostra em Uso), então entra o que você usa no terminal, em outras conversas e em outros computadores.
- **Não gasta tokens:** a leitura não fala com o modelo e o mod não acrescenta nada ao contexto das conversas.
- **Várias conversas abertas dividem uma leitura só**, e se o servidor responder "muitas requisições" todas esperam 1 minuto.
- **Hora da leitura:** a última linha mostra quando o consumo foi lido (hora, minuto e segundo); se ela parar de andar, a leitura está em pausa.
- **Janela estreita:** o horário vai para a linha de baixo; sem espaço nem para a barra, ficam só as porcentagens.

Os textos estão em português e o horário é sempre o de Brasília (UTC−3). Funciona com login de assinatura do Claude (Pro, Max); com chave de API não há limites de plano para mostrar.

> A leitura do consumo usa um endereço da Anthropic sem documentação pública. Se ele mudar, a barra continua mostrando o consumo que vem nas respostas da própria conversa.

## Instalar

No terminal, dentro do Claude Code:

```
/plugin install consumo-plano --marketplace eduardo-andreolla/consumo-plano
```

Responda `y` para adicionar o marketplace e escolha o escopo de usuário (o primeiro, com Enter).

Ou num shell:

```
claude plugin install consumo-plano --marketplace eduardo-andreolla/consumo-plano
```

No app Claude Desktop, onde `/plugin` não roda: clique em **+** ao lado da caixa de mensagem, depois **Plugins**, **Add marketplace** com `eduardo-andreolla/consumo-plano` e **Add plugin**.

A barra aparece nas conversas novas. Numa conversa que já estava aberta, digite `/reload-plugins`.

---

**English:** a Claude Code mod that shows your Claude plan usage (5-hour and weekly windows) as colored progress bars with reset times, beside the prompt. It refreshes every 10 seconds from your account, costs no tokens, and shares one reading across open sessions. Text is in Brazilian Portuguese and times are in Brasília time (UTC−3).

## Licença

MIT
