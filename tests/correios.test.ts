import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  brasilApiProvider,
  formatCep,
  lookupCepChain,
  normalizeCep,
  parseBrasilApi,
  parseCorreiosEndereco,
  parseViaCep,
  viaCepProvider,
} from "../lib/cep";
import {
  buscarEnderecoCorreios,
  correiosConfigurado,
  cotarCorreios,
  extrairPrazoDias,
  extrairPrecoCentavos,
  getCorreiosConfig,
  limparCacheTokenCorreios,
  parsePrecoCorreiosCentavos,
  parseServicosCorreios,
} from "../lib/correios";
import { codigoFreteCorreios, isShippingCode, rotuloMetodoEnvio } from "../lib/shipping-shared";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const configComChave = () => getCorreiosConfig({
  CORREIOS_CHAVE_ACESSO: "chave-de-teste",
  CORREIOS_SERVICOS: "PAC:03298,SEDEX:03220",
  CORREIOS_CONTRATO: "123456",
  CORREIOS_DR: "7",
});

describe("normalizeCep / formatCep", () => {
  it("aceita com ou sem máscara", () => {
    assert.equal(normalizeCep("60000-000"), "60000000");
    assert.equal(normalizeCep(" 60150000 "), "60150000");
    assert.equal(formatCep("60000000"), "60000-000");
  });
  it("rejeita CEP incompleto ou inválido", () => {
    assert.equal(normalizeCep("60000"), null);
    assert.equal(normalizeCep(""), null);
    assert.equal(normalizeCep(null), null);
    assert.equal(normalizeCep("abcdefgh"), null);
  });
});

describe("parseServicosCorreios", () => {
  it("lê NOME:CODIGO separados por vírgula", () => {
    assert.deepEqual(parseServicosCorreios("PAC:03298,SEDEX:03220"), [
      { nome: "PAC", codigo: "03298" },
      { nome: "SEDEX", codigo: "03220" },
    ]);
  });
  it("ignora entradas inválidas e códigos repetidos", () => {
    assert.deepEqual(parseServicosCorreios("PAC:03298,lixo,:123,PAC2:03298,SEDEX 10:03190"), [
      { nome: "PAC", codigo: "03298" },
      { nome: "SEDEX 10", codigo: "03190" },
    ]);
    assert.deepEqual(parseServicosCorreios(""), []);
    assert.deepEqual(parseServicosCorreios(undefined), []);
  });
});

describe("código de frete e rótulo", () => {
  it("deriva CORREIOS_<SERVIÇO> sanitizado", () => {
    assert.equal(codigoFreteCorreios("PAC"), "CORREIOS_PAC");
    assert.equal(codigoFreteCorreios("SEDEX 10"), "CORREIOS_SEDEX_10");
    assert.equal(codigoFreteCorreios("PÁC"), "CORREIOS_PAC");
    assert.equal(codigoFreteCorreios(""), "CORREIOS_SERVICO");
  });
  it("valida formato e rotula", () => {
    assert.equal(isShippingCode("LOCAL"), true);
    assert.equal(isShippingCode("TERCEIRIZADA"), true);
    assert.equal(isShippingCode("CORREIOS_PAC"), true);
    assert.equal(isShippingCode("CORREIOS_"), false);
    assert.equal(isShippingCode("GRATIS"), false);
    assert.equal(isShippingCode(42), false);
    assert.equal(rotuloMetodoEnvio("CORREIOS_SEDEX"), "Correios SEDEX");
    assert.equal(rotuloMetodoEnvio("LOCAL"), "Entrega local");
  });
});

describe("parsePrecoCorreiosCentavos", () => {
  it("converte formatos brasileiro e numérico", () => {
    assert.equal(parsePrecoCorreiosCentavos("12,34"), 1234);
    assert.equal(parsePrecoCorreiosCentavos("1.234,56"), 123456);
    assert.equal(parsePrecoCorreiosCentavos("R$ 9,90"), 990);
    assert.equal(parsePrecoCorreiosCentavos(12.34), 1234);
    assert.equal(parsePrecoCorreiosCentavos("12.34"), 1234);
    assert.equal(parsePrecoCorreiosCentavos("1.234"), 123400);
    assert.equal(parsePrecoCorreiosCentavos(0), 0);
  });
  it("rejeita ilegível ou negativo", () => {
    assert.equal(parsePrecoCorreiosCentavos("abc"), null);
    assert.equal(parsePrecoCorreiosCentavos("-5,00"), null);
    assert.equal(parsePrecoCorreiosCentavos(null), null);
    assert.equal(parsePrecoCorreiosCentavos(undefined), null);
  });
});

describe("extrair preço/prazo de item", () => {
  it("prioriza pcFinal e aceita vlPreco", () => {
    assert.equal(extrairPrecoCentavos({ pcBase: "10,00", pcFinal: "12,34" }), 1234);
    assert.equal(extrairPrecoCentavos({ vlPreco: 20.5 }), 2050);
    assert.equal(extrairPrecoCentavos({}), null);
  });
  it("lê prazo em número ou texto", () => {
    assert.equal(extrairPrazoDias({ prazoEntrega: 5 }), 5);
    assert.equal(extrairPrazoDias({ nuPrazo: "3" }), 3);
    assert.equal(extrairPrazoDias({ prazo: "7 dias úteis" }), 7);
    assert.equal(extrairPrazoDias({}), null);
  });
});

describe("parsers de endereço", () => {
  it("ViaCEP: endereço, erro e incompleto", () => {
    assert.deepEqual(
      parseViaCep({ cep: "60000-000", logradouro: "Rua A", bairro: "Centro", localidade: "Fortaleza", uf: "ce" }, "60000000"),
      { postalCode: "60000-000", street: "Rua A", neighborhood: "Centro", city: "Fortaleza", state: "CE" },
    );
    assert.equal(parseViaCep({ erro: true }, "99999999"), "not_found");
    assert.equal(parseViaCep({ cep: "60000-000" }, "60000000"), null);
  });
  it("BrasilAPI e Correios", () => {
    assert.equal(
      parseBrasilApi({ cep: "01310100", state: "SP", city: "São Paulo", neighborhood: "Bela Vista", street: "Av. Paulista" }, "01310100")?.city,
      "São Paulo",
    );
    assert.equal(
      parseCorreiosEndereco({ cep: "60000000", uf: "CE", localidade: "Fortaleza", logradouro: "Rua A", bairro: "Centro" }, "60000000")?.neighborhood,
      "Centro",
    );
    assert.equal(parseCorreiosEndereco({ mensagem: "erro" }, "60000000"), null);
  });
});

describe("cadeia de provedores de CEP", () => {
  const enderecoViaCep = { cep: "60000-000", logradouro: "Rua A", bairro: "Centro", localidade: "Fortaleza", uf: "CE" };

  it("usa o primeiro que encontra", async () => {
    const resultado = await lookupCepChain("60000000", [
      viaCepProvider(async () => jsonResponse(enderecoViaCep)),
      brasilApiProvider(async () => { throw new Error("não deveria chamar"); }),
    ]);
    assert.equal(resultado.status, "found");
    if (resultado.status === "found") assert.equal(resultado.source, "viacep");
  });

  it("cai para o próximo quando um provedor falha", async () => {
    const resultado = await lookupCepChain("01310100", [
      viaCepProvider(async () => jsonResponse({}, 500)),
      brasilApiProvider(async () => jsonResponse({
        cep: "01310100", state: "SP", city: "São Paulo", neighborhood: "Bela Vista", street: "Av. Paulista",
      })),
    ]);
    assert.equal(resultado.status, "found");
    if (resultado.status === "found") assert.equal(resultado.source, "brasilapi");
  });

  it("só diz não encontrado se todos disserem que não existe", async () => {
    const naoEncontrado = await lookupCepChain("99999999", [
      viaCepProvider(async () => jsonResponse({ erro: true })),
      brasilApiProvider(async () => jsonResponse({ message: "not found" }, 404)),
    ]);
    assert.equal(naoEncontrado.status, "not_found");

    const indisponivel = await lookupCepChain("99999999", [
      viaCepProvider(async () => jsonResponse({ erro: true })),
      brasilApiProvider(async () => { throw new Error("rede caiu"); }),
    ]);
    assert.equal(indisponivel.status, "unavailable");
  });
});

describe("configuração dos Correios", () => {
  it("desligada sem credenciais; ligada com chave ou usuário+código+vínculo", () => {
    assert.equal(correiosConfigurado(getCorreiosConfig({})), false);
    assert.equal(correiosConfigurado(getCorreiosConfig({ CORREIOS_USUARIO: "u", CORREIOS_CODIGO_ACESSO: "c" })), false);
    assert.equal(correiosConfigurado(getCorreiosConfig({
      CORREIOS_USUARIO: "u", CORREIOS_CODIGO_ACESSO: "c", CORREIOS_CARTAO_POSTAGEM: "123",
    })), true);
    assert.equal(correiosConfigurado(configComChave()), true);
  });
  it("pacote inválido desliga a cotação; ausente usa o padrão", () => {
    assert.equal(getCorreiosConfig({ CORREIOS_PESO_GRAMAS: "abc" }).pacote, null);
    assert.equal(getCorreiosConfig({ CORREIOS_ALTURA_CM: "0" }).pacote, null);
    assert.deepEqual(getCorreiosConfig({}).pacote, {
      pesoGramas: 500, comprimentoCm: 20, larguraCm: 15, alturaCm: 5,
    });
  });
  it("homologação troca a base e override de prazo é respeitado", () => {
    const config = getCorreiosConfig({
      CORREIOS_AMBIENTE: "homologacao",
      CORREIOS_PRAZO_URL: "https://exemplo.test/prazo/v3/nacional",
    });
    assert.match(config.urls.cepBase, /^https:\/\/apihom\.correios\.com\.br\//);
    assert.equal(config.urls.prazo, "https://exemplo.test/prazo/v3/nacional");
  });
});

describe("buscarEnderecoCorreios", () => {
  it("usa a chave como Bearer e interpreta o endereço; 404 vira null", async () => {
    const chamadas: { url: string; auth?: string }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      chamadas.push({ url, auth: (init?.headers as Record<string, string>)?.Authorization });
      return url.includes("99999999")
        ? jsonResponse({ mensagem: "não encontrado" }, 404)
        : jsonResponse({ cep: "60000000", uf: "CE", localidade: "Fortaleza", logradouro: "Rua A", bairro: "Centro" });
    };
    const endereco = await buscarEnderecoCorreios("60000-000", { config: configComChave(), fetchFn });
    assert.equal(endereco?.city, "Fortaleza");
    assert.equal(chamadas[0].auth, "Bearer chave-de-teste");
    assert.match(chamadas[0].url, /\/cep\/v2\/enderecos\/60000000$/);
    assert.equal(await buscarEnderecoCorreios("99999999", { config: configComChave(), fetchFn }), null);
  });
});

describe("cotarCorreios", () => {
  const pacote = { pesoGramas: 500, comprimentoCm: 20, larguraCm: 15, alturaCm: 5 };
  const servicos = [
    { nome: "PAC", codigo: "03298" },
    { nome: "SEDEX", codigo: "03220" },
  ];

  it("combina preço e prazo, ordena por preço e omite serviço com erro", async () => {
    const fetchFn = async (url: string) => {
      if (url.includes("/preco/")) {
        return jsonResponse([
          { coProduto: "03298", pcFinal: "25,90" },
          { coProduto: "03220", pcFinal: "45,00" },
        ]);
      }
      return jsonResponse([
        { coProduto: "03298", prazoEntrega: 7 },
        { coProduto: "03220", txErro: "serviço indisponível" },
      ]);
    };
    const cotacoes = await cotarCorreios(
      { cepOrigem: "60000-000", cepDestino: "01310100", pacote, servicos },
      { config: configComChave(), fetchFn },
    );
    assert.equal(cotacoes.length, 2);
    assert.equal(cotacoes[0].codigoFrete, "CORREIOS_PAC");
    assert.equal(cotacoes[0].precoCentavos, 2590);
    assert.equal(cotacoes[0].prazoDias, 7);
    // Prazo com erro não derruba o serviço: volta "a confirmar".
    assert.equal(cotacoes[1].codigoFrete, "CORREIOS_SEDEX");
    assert.equal(cotacoes[1].prazoDias, null);
  });

  it("falha total de preço retorna lista vazia (fallback da loja assume)", async () => {
    const fetchFn = async () => jsonResponse({ mensagem: "erro" }, 500);
    const cotacoes = await cotarCorreios(
      { cepOrigem: "60000000", cepDestino: "01310100", pacote, servicos },
      { config: configComChave(), fetchFn },
    );
    assert.deepEqual(cotacoes, []);
  });

  it("gera token com Basic, cacheia e renova após 401", async () => {
    limparCacheTokenCorreios();
    let tokensGerados = 0;
    let chamadasPreco = 0;
    const config = getCorreiosConfig({
      CORREIOS_USUARIO: "usuario-teste",
      CORREIOS_CODIGO_ACESSO: "codigo-teste",
      CORREIOS_CARTAO_POSTAGEM: "1234567890",
      CORREIOS_SERVICOS: "PAC:03298",
    });
    const fetchFn = async (url: string, init?: RequestInit) => {
      if (url.includes("/token/")) {
        tokensGerados += 1;
        const auth = (init?.headers as Record<string, string>)?.Authorization ?? "";
        assert.equal(auth, `Basic ${Buffer.from("usuario-teste:codigo-teste").toString("base64")}`);
        assert.deepEqual(JSON.parse(String(init?.body)), { numero: "1234567890" });
        return jsonResponse({ token: `token-${tokensGerados}`, expiresIn: 3600 });
      }
      if (url.includes("/preco/")) {
        chamadasPreco += 1;
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === "Bearer token-1" && chamadasPreco === 1) return jsonResponse({}, 401);
        return jsonResponse([{ coProduto: "03298", pcFinal: "10,00" }]);
      }
      return jsonResponse([{ coProduto: "03298", prazoEntrega: 3 }]);
    };
    const entrada = { cepOrigem: "60000000", cepDestino: "01310100", pacote, servicos: [servicos[0]] };
    const primeira = await cotarCorreios(entrada, { config, fetchFn });
    assert.equal(primeira[0]?.precoCentavos, 1000);
    assert.equal(tokensGerados, 2); // token inicial + renovação após o 401
    const segunda = await cotarCorreios(entrada, { config, fetchFn });
    assert.equal(segunda[0]?.prazoDias, 3);
    assert.equal(tokensGerados, 2); // segunda cotação reusa o cache
    limparCacheTokenCorreios();
  });
});
