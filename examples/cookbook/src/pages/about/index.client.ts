/** Страница «о проекте»: разметка статична, из сервера ей нужен только собственный адрес (9). */

import { type PageData, SITE, share } from '../../site.js';

import type { Members } from '@mote-js/core';

export default {
  head(props: Members) {
    const data = props.data as null | PageData;
    const at = data?.absolute ?? '/about';
    const title = `${SITE.name} — о проекте`;
    return { description: SITE.description, meta: share(at, title, SITE.description, 'website'), title };
  },
  props: { data: null as null | PageData },
};
