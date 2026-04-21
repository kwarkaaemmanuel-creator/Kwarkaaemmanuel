import { format, isToday, isTomorrow, isYesterday } from "date-fns";

export function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

export function formatRelativeDate(dateString: string) {
  const date = new Date(dateString);
  if (isToday(date)) {
    return "Today, " + format(date, "h:mm a");
  }
  if (isTomorrow(date)) {
    return "Tomorrow, " + format(date, "h:mm a");
  }
  if (isYesterday(date)) {
    return "Yesterday, " + format(date, "h:mm a");
  }
  return format(date, "MMM d, h:mm a");
}

export function formatShortDate(dateString: string) {
  return format(new Date(dateString), "MMM d");
}
