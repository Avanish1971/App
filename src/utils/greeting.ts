// Mobile app ka greeting: time ke hisaab se Good Morning / Afternoon / Evening (India ke time se)
//   subah 5 se dopahar 12 tak  -> Good Morning
//   dopahar 12 se shaam 5 tak  -> Good Afternoon
//   shaam 5 baje se subah 5 tak -> Good Evening
export function greetingFor(now: Date = new Date()): string {
  const h = Number(now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false })) % 24;
  if (h >= 5 && h < 12) return 'Good Morning';
  if (h >= 12 && h < 17) return 'Good Afternoon';
  return 'Good Evening';
}
