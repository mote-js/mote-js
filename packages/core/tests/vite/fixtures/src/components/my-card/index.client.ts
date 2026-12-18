// Логика компонента (1.1): состояние живёт здесь, разметка — рядом в index.html.
import { defineComponent } from '@mote-js/core';

export default defineComponent({ state: () => ({ label: 'карточка' }) });
