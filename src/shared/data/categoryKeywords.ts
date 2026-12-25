/**
 * Fonte única de palavras-chave para categorização automática.
 * Consumida por ImportButton, autoCategorize e aiCategorize.
 */
export const CATEGORY_KEYWORDS: Record<string, string[]> = {
  // Vem primeiro: o nome do cartão no extrato da conta é o pagamento da fatura.
  'Pagamento de Fatura': ['pagamento fatura', 'pagamento de fatura', 'pagto fatura', 'pag fatura', 'pgto fatura', 'fatura cartao', 'itau black', 'itau visa', 'itau master', 'int mc black'],
  // Subcategorias antes das categorias gerais do mesmo grupo: a primeira que casa vence.
  'Delivery':       ['ifood', 'rappi', 'ze delivery'],
  'Padaria e lanches': ['padaria', 'panificadora', 'lanchonete'],
  'Alimentação':    ['supermercado', 'carrefour', 'extra', 'mercado', 'atacadao', 'assai', 'hortifruti', 'acougue'],
  'Restaurantes':   ['mcdonalds', 'mc donalds', 'burger', 'pizza', 'lanches', 'restaurante', 'churrascaria'],
  'Transporte por app': ['uber', '99app', '99 pop'],
  'Combustível':    ['posto', 'shell', 'ipiranga', 'gasolina', 'combustivel'],
  'Estacionamento e pedágio': ['estacionamento', 'sem parar', 'pedagio', 'conectcar'],
  'IPVA e licenciamento': ['ipva', 'detran', 'licenciamento'],
  'Contas da Casa': ['energia', 'enel', 'equatorial', 'cemig', 'copel', 'sabesp', 'saneamento', 'saneago', 'demae', 'agua', 'comgas', 'internet', 'vivo fibra', 'claro net', 'oi fibra'],
  'Streaming':      ['netflix', 'spotify', 'disney', 'hbo max', 'globoplay', 'youtube premium', 'deezer', 'max.com'],
  'Apps e nuvem':   ['google one', 'apple.com', 'icloud', 'microsoft', 'dropbox'],
  'Assinaturas':    ['amazon prime'],
  'Farmácia':       ['farmacia', 'drogasil', 'drogaria', 'droga raia', 'pague menos', 'raia drogasil'],
  'Academia e esporte': ['academia', 'crossfit', 'smart fit', 'smartfit'],
  'Saúde':          ['hospital', 'laboratorio', 'clinica', 'unimed'],
  'Material escolar': ['papelaria', 'uniforme'],
  'Educação':       ['escola', 'colegio', 'faculdade', 'curso', 'udemy', 'alura', 'livraria'],
  'Impostos/Taxas': ['iptu', 'darf', 'multa'],
  'Tarifas Bancárias': ['iof', 'juros', 'tarifa', 'anuidade', 'cesta de servicos', 'encargos'],
  'Saque em dinheiro': ['saque'],
  'Seguros':        ['seguro', 'porto seguro', 'mapfre', 'sulamerica'],
  'Barbearia e salão': ['barbearia', 'barbeiro', 'salao de beleza'],
  'Presentes/Doações': ['igreja', 'dizimo', 'doacao'],
  'Pets':           ['petz', 'cobasi', 'pet shop', 'petshop', 'veterinario'],
  'Viagem':         ['latam', 'gol linhas', 'azul linhas', 'booking', 'airbnb', 'hotel', 'decolar'],
  'Salário':        ['salario', 'pagto salario', 'folha de pagamento'],
  'Rendimento de aplicação': ['rendimento', 'rend pago', 'dividendo', 'jcp'],
  'Investimento':   ['resgate'],
  'Estorno de compra': ['estorno'],
  'Reembolso':      ['reembolso', 'cashback'],
};
