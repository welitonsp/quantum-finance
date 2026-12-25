/** Teto do arquivo de importação: fatura e extrato anual ficam bem abaixo de 10 MB. */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const FILE_TOO_LARGE = 'FILE_TOO_LARGE';
export const FILE_TOO_LARGE_MESSAGE = 'O arquivo é grande demais. Use um arquivo de até 10 MB ou divida o período.';
/** PDF: fatura ou extrato real não chega perto disso. */
export const MAX_PDF_PAGES = 200;
/** Faturas escolhidas de uma vez: dois anos de um cartão. */
export const MAX_BATCH_FILES = 24;
