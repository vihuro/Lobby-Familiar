import { normalizeText } from './format';

export type SpendingTypeId =
  | 'alimentacao'
  | 'cuidado_bem_estar'
  | 'moradia'
  | 'assinaturas'
  | 'transporte'
  | 'educacao'
  | 'compras_lazer'
  | 'impostos_financeiro'
  | 'cartao'
  | 'receita'
  | 'outros';

export interface SpendingTypeMeta {
  id: SpendingTypeId;
  label: string;
  shortLabel: string;
  textClass: string;
  dotClass: string;
}

export const SPENDING_TYPES: Record<SpendingTypeId, SpendingTypeMeta> = {
  alimentacao: {
    id: 'alimentacao',
    label: 'Alimentação',
    shortLabel: 'Alimentação',
    textClass: 'text-orange-700 dark:text-orange-300',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
  },
  cuidado_bem_estar: {
    id: 'cuidado_bem_estar',
    label: 'Cuidado & Bem-estar',
    shortLabel: 'Bem-estar',
    textClass: 'text-rose-700 dark:text-rose-300',
    dotClass: 'bg-rose-500 dark:bg-rose-400',
  },
  moradia: {
    id: 'moradia',
    label: 'Moradia & Casa',
    shortLabel: 'Moradia',
    textClass: 'text-sky-700 dark:text-sky-300',
    dotClass: 'bg-sky-500 dark:bg-sky-400',
  },
  assinaturas: {
    id: 'assinaturas',
    label: 'Assinaturas & Serviços',
    shortLabel: 'Assinaturas',
    textClass: 'text-violet-700 dark:text-violet-300',
    dotClass: 'bg-violet-500 dark:bg-violet-400',
  },
  transporte: {
    id: 'transporte',
    label: 'Transporte',
    shortLabel: 'Transporte',
    textClass: 'text-amber-700 dark:text-amber-300',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
  },
  educacao: {
    id: 'educacao',
    label: 'Educação',
    shortLabel: 'Educação',
    textClass: 'text-cyan-700 dark:text-cyan-300',
    dotClass: 'bg-cyan-500 dark:bg-cyan-400',
  },
  compras_lazer: {
    id: 'compras_lazer',
    label: 'Compras & Lazer',
    shortLabel: 'Lazer',
    textClass: 'text-pink-700 dark:text-pink-300',
    dotClass: 'bg-pink-500 dark:bg-pink-400',
  },
  impostos_financeiro: {
    id: 'impostos_financeiro',
    label: 'Impostos & Financeiro',
    shortLabel: 'Financeiro',
    textClass: 'text-slate-700 dark:text-slate-300',
    dotClass: 'bg-slate-500 dark:bg-slate-400',
  },
  cartao: {
    id: 'cartao',
    label: 'Fatura de Cartão',
    shortLabel: 'Fatura',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    dotClass: 'bg-indigo-500 dark:bg-indigo-400',
  },
  receita: {
    id: 'receita',
    label: 'Receita / Entrada',
    shortLabel: 'Receita',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    dotClass: 'bg-emerald-500 dark:bg-emerald-400',
  },
  outros: {
    id: 'outros',
    label: 'Outros Gastos',
    shortLabel: 'Outros',
    textClass: 'text-slate-600 dark:text-slate-400',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
  },
};

export const FILTERABLE_SPENDING_TYPES: SpendingTypeMeta[] = [
  SPENDING_TYPES.alimentacao,
  SPENDING_TYPES.cuidado_bem_estar,
  SPENDING_TYPES.moradia,
  SPENDING_TYPES.assinaturas,
  SPENDING_TYPES.transporte,
  SPENDING_TYPES.educacao,
  SPENDING_TYPES.compras_lazer,
  SPENDING_TYPES.impostos_financeiro,
  SPENDING_TYPES.cartao,
  SPENDING_TYPES.outros,
];

function matchesAny(haystack: string, patterns: RegExp[]): boolean {
  return patterns.some((re) => re.test(haystack));
}

export function classifySpendingType(input: {
  cat?: string;
  desc?: string;
  via?: string;
  tipo?: string;
  obs?: string;
}): SpendingTypeMeta {
  const tipoNorm = normalizeText(input.tipo || '');
  if (tipoNorm === 'receita' || tipoNorm === 'entrada') {
    return SPENDING_TYPES.receita;
  }

  const catNorm = normalizeText(input.cat || '');
  const descNorm = normalizeText(input.desc || '');
  const text = `${catNorm} ${descNorm} ${normalizeText(input.obs || '')}`.trim();

  // Credit card invoice liquidation
  if (
    tipoNorm === 'liquidacao' ||
    /\bfatura\b/.test(descNorm) ||
    catNorm.includes('fatura') ||
    (catNorm.includes('cartao') &&
      (descNorm.includes('fatura') ||
        descNorm.includes('cartao') ||
        descNorm.includes('pagto') ||
        descNorm.includes('pgto')))
  ) {
    return SPENDING_TYPES.cartao;
  }

  // Alimentação
  if (
    matchesAny(text, [
      /\baliment/,
      /\bmercad/,
      /\bsupermercad/,
      /\bacougue\b/,
      /\bpadaria\b/,
      /\bfeira\b/,
      /\bhortifruti\b/,
      /\bifood\b/,
      /\brappi\b/,
      /\brestaurant/,
      /\blanche/,
      /\bpizz/,
      /\bhamburg/,
      /\bcafe\b/,
      /\bstarbucks\b/,
      /\bchurrasc/,
      /\bsushi\b/,
      /\bcomida\b/,
      /\brefeic/,
      /\bmarmita\b/,
      /\bsorvet/,
      /\bdoceria\b/,
      /\bcarrefour\b/,
      /\bassai\b/,
      /\batacadao\b/,
      /\bpao de acucar\b/,
      /\bextra\b/,
      /\bdia\s+super/,
      /\boba\b/,
    ])
  ) {
    return SPENDING_TYPES.alimentacao;
  }

  // Cuidado & Bem-estar
  if (
    matchesAny(text, [
      /\bsaude\b/,
      /\bcuidado/,
      /\bbem[\s-]*estar\b/,
      /\bfarmacia\b/,
      /\bdrogaria\b/,
      /\bdrogasil\b/,
      /\braia\b/,
      /\bpague menos\b/,
      /\bmedic/,
      /\bclinic/,
      /\bhospital\b/,
      /\bexame\b/,
      /\blaboratorio\b/,
      /\bdentist/,
      /\bodonto/,
      /\bpsicolog/,
      /\bterapia\b/,
      /\bfisioterap/,
      /\bnutric/,
      /\bacademia\b/,
      /\bsmart\s*fit\b/,
      /\bgympass\b/,
      /\bwellhub\b/,
      /\btotalpass\b/,
      /\bpilates\b/,
      /\bcrossfit\b/,
      /\bbarbearia\b/,
      /\bsalao\b/,
      /\bcabelo\b/,
      /\bmanicure\b/,
      /\bestetic/,
      /\bbeleza\b/,
      /\bcosmetic/,
      /\bperfum/,
      /\bboticario\b/,
      /\bnatura\b/,
      /\bplano de saude\b/,
      /\bunimed\b/,
      /\bamil\b/,
      /\bsulamerica\b/,
      /\bpet\b/,
      /\bveterinar/,
      /\bracao\b/,
    ])
  ) {
    return SPENDING_TYPES.cuidado_bem_estar;
  }

  // Assinaturas & Serviços Digitais
  if (
    matchesAny(text, [
      /\bassinatur/,
      /\bstreaming\b/,
      /\bnetflix\b/,
      /\bspotify\b/,
      /\bdisney/,
      /\bhbo\b/,
      /\bmax\b/,
      /\bprime\s*(video)?\b/,
      /\bamazon\s*prime\b/,
      /\bapple\b/,
      /\bicloud\b/,
      /\bgoogle\s*(one|workspace|play|cloud|ai)\b/,
      /\byoutube\b/,
      /\bchatgpt\b/,
      /\bopenai\b/,
      /\bclaude\b/,
      /\bcanva\b/,
      /\badobe\b/,
      /\bmicrosoft\b/,
      /\boffice\s*365\b/,
      /\bgloboplay\b/,
      /\bparamount\b/,
      /\bdeezer\b/,
      /\bmeli\+?/,
      /\bclub\b/,
      /\bclube\b/,
      /\bsoftware\b/,
      /\bsaas\b/,
      /\bdominio\b/,
      /\bhospedagem\b/,
      /\bcelular\b/,
      /\bvivo\b/,
      /\bclaro\b/,
      /\btim\b/,
      /\bplano\s*(movel|celular|controle|pos)\b/,
    ])
  ) {
    return SPENDING_TYPES.assinaturas;
  }

  // Moradia & Casa
  if (
    matchesAny(text, [
      /\bmoradia\b/,
      /\bhabitac/,
      /\baluguel\b/,
      /\bcondominio\b/,
      /\biptu\b/,
      /\benergia\b/,
      /\bluz\b/,
      /\benel\b/,
      /\bcemig\b/,
      /\bcpfl\b/,
      /\blight\b/,
      /\bagua\b/,
      /\bsabesp\b/,
      /\bgas\b/,
      /\bcomgas\b/,
      /\binternet\b/,
      /\bfibra\b/,
      /\bwifi\b/,
      /\bmanutencao\b/,
      /\breforma\b/,
      /\blimpeza\b/,
      /\bdiarista\b/,
      /\bfaxina\b/,
      /\bmoveis\b/,
      /\bdecorac/,
      /\bcasa\b/,
      /\blar\b/,
      /\bseguro residencial\b/,
      /\bleroy\b/,
    ])
  ) {
    return SPENDING_TYPES.moradia;
  }

  // Transporte
  if (
    matchesAny(text, [
      /\btransport/,
      /\buber\b/,
      /\b99\b/,
      /\btaxi\b/,
      /\bcombustivel\b/,
      /\bgasolina\b/,
      /\betanol\b/,
      /\bposto\b/,
      /\bshell\b/,
      /\bipiranga\b/,
      /\bpetrobras\b/,
      /\bpedagio\b/,
      /\bsem\s*parar\b/,
      /\bveloe\b/,
      /\bconectcar\b/,
      /\btag\b/,
      /\bestacionament/,
      /\boficina\b/,
      /\bmecanic/,
      /\bpneu\b/,
      /\bipva\b/,
      /\bseguro auto\b/,
      /\bcarro\b/,
      /\bveiculo\b/,
      /\bmoto\b/,
      /\bpassagem\b/,
      /\bmetro\b/,
      /\bonibus\b/,
      /\bbilhete\b/,
    ])
  ) {
    return SPENDING_TYPES.transporte;
  }

  // Educação
  if (
    matchesAny(text, [
      /\beducac/,
      /\bescola\b/,
      /\bcolegio\b/,
      /\bfaculdade\b/,
      /\buniversidade\b/,
      /\bmensalidade\b/,
      /\bcurso\b/,
      /\bpos[\s-]*grad/,
      /\bmba\b/,
      /\bingles\b/,
      /\bidioma/,
      /\blivro/,
      /\bpapelaria\b/,
      /\bmaterial escolar\b/,
      /\budemy\b/,
      /\balura\b/,
      /\bhotmart\b/,
      /\bcoura?sera\b/,
    ])
  ) {
    return SPENDING_TYPES.educacao;
  }

  // Compras & Lazer
  if (
    matchesAny(text, [
      /\blazer\b/,
      /\bentreteniment/,
      /\bcinema\b/,
      /\bshow\b/,
      /\bteatro\b/,
      /\bviagem\b/,
      /\bhotel\b/,
      /\bairbnb\b/,
      /\baereo\b/,
      /\bvoo\b/,
      /\broupa/,
      /\bvestuari/,
      /\bcalcado/,
      /\btenis\b/,
      /\bshopping\b/,
      /\bcompra/,
      /\bmercado livre\b/,
      /\bamazon\b/,
      /\bshopee\b/,
      /\bshein\b/,
      /\bmagalu\b/,
      /\bmagazine\b/,
      /\bpresente\b/,
      /\bbrinquedo/,
      /\bgame/,
      /\bjogo/,
      /\bsteam\b/,
      /\bplaystation\b/,
      /\bxbox\b/,
    ])
  ) {
    return SPENDING_TYPES.compras_lazer;
  }

  // Impostos, PJ & Financeiro
  if (
    matchesAny(text, [
      /\bimpost/,
      /\bdas\b/,
      /\bdarf\b/,
      /\binss\b/,
      /\birpf\b/,
      /\bcontabil/,
      /\bcontador\b/,
      /\btaxa\b/,
      /\btarifa\b/,
      /\biof\b/,
      /\bjuros\b/,
      /\bempr[eé]stim/,
      /\bfinanciament/,
      /\binvestiment/,
      /\bprevidenc/,
      /\bseguro\b/,
      /\bbanco\b/,
      /\bpj\b/,
      /\bfiscal\b/,
      /\bdivida\b/,
      /\bacordo\b/,
    ])
  ) {
    return SPENDING_TYPES.impostos_financeiro;
  }

  return SPENDING_TYPES.outros;
}
