// One fixed locale and time zone, so server-rendered and browser-rendered dates always match.
const TZ = "Europe/Berlin";
const dateTime = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dateOnly = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: TZ });

export const formatDateTime = (t: number | string | Date) => dateTime.format(new Date(t));
export const formatDate = (t: number | string | Date) => dateOnly.format(new Date(t));
