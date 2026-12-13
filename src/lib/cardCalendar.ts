/** Calendário civil cadastrado em Hoje; não calcula competência ou cobrança de fatura. */
function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function cardDateForDay(year: number, monthOneBased: number, day: number): Date {
  return new Date(year, monthOneBased - 1, Math.min(day, daysInMonth(year, monthOneBased)));
}

export function nextCardMonthlyDate(todayDate: Date, dueDay: number): Date {
  const thisMonth = todayDate.getMonth() + 1;
  const candidate = cardDateForDay(todayDate.getFullYear(), thisMonth, dueDay);
  if (candidate >= todayDate) return candidate;
  return cardDateForDay(todayDate.getFullYear(), thisMonth + 1, dueDay);
}
