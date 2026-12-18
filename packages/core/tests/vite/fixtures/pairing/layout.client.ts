/** Логика обёртки: её берёт `layout.html`, а не соседний `index.client.ts` (4). */
export default {
  helpers: { shout: (text: string) => text.toUpperCase() },
  props: { lead: '' },
};
