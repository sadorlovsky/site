import type { ImageMetadata } from "astro";
import staktoIcon from "../assets/projects/stakto/icon.svg";

type Lang = "en" | "ru";
type Text = Record<Lang, string>;

interface Screen {
  /** Every screen exists in both languages and both schemes: a screenshot is
      interface too, and the page around it changes in both. */
  images: Record<Lang, Record<"light" | "dark", ImageMetadata>>;
  alt: Text;
}

export interface Project {
  /** The anchor: /projects#stakto */
  id: string;
  name: string;
  url: string;
  icon: ImageMetadata;
  tagline: Text;
  /** One paragraph each. */
  about: Text[];
  facts: { label: Text; value: Text }[];
  /** The project's own colours, top to bottom, behind its screens. */
  ground: [string, string];
  /** Three: the middle one leads. */
  screens: [Screen, Screen, Screen];
}

const shots = import.meta.glob<ImageMetadata>("../assets/projects/**/*.webp", {
  eager: true,
  import: "default",
});

function screen(project: string, name: string, alt: Text): Screen {
  const image = (lang: Lang, scheme: "light" | "dark") => {
    const path = `../assets/projects/${project}/${name}-${lang}-${scheme}.webp`;
    const found = shots[path];
    if (!found) throw new Error(`No screenshot at ${path}`);
    return found;
  };
  const both = (lang: Lang) => ({
    light: image(lang, "light"),
    dark: image(lang, "dark"),
  });
  return { images: { en: both("en"), ru: both("ru") }, alt };
}

/** Newest first. */
export const projects: Project[] = [
  {
    id: "stakto",
    name: "Stakto",
    url: "https://stakto.app",
    icon: staktoIcon,
    tagline: {
      en: "A private day planner for iPhone",
      ru: "Приватный планировщик дня для iPhone",
    },
    about: [
      {
        en: "Tasks sit on a timeline, and the longer one takes, the taller it is. A day that doesn’t fit looks like one before it starts.",
        ru: "Задачи стоят на таймлайне, и чем дольше дело, тем оно выше. Если в день всё не помещается, это видно заранее.",
      },
      {
        en: "Everything stays on the phone, with no account and no analytics. Sync is optional and end-to-end encrypted: directly over Wi-Fi, or through a server that can be your own. An AI assistant can see the day and add to it, if you let it.",
        ru: "Всё хранится на телефоне, без аккаунта и аналитики. Синхронизация по желанию и со сквозным шифрованием: напрямую по Wi-Fi или через сервер, можно свой. ИИ-ассистент может видеть день и добавлять задачи, если ему разрешить.",
      },
    ],
    facts: [
      {
        label: { en: "Status", ru: "Статус" },
        value: { en: "In development", ru: "В разработке" },
      },
      {
        label: { en: "Started", ru: "Начат" },
        value: { en: "December 2026", ru: "Декабрь 2026" },
      },
      {
        label: { en: "Built with", ru: "Сделан на" },
        value: { en: "Swift, SwiftUI, SwiftData", ru: "Swift, SwiftUI, SwiftData" },
      },
      {
        label: { en: "Price", ru: "Цена" },
        value: { en: "Free, no subscription", ru: "Бесплатно, без подписки" },
      },
    ],
    ground: ["#ff9e61", "#f24d5c"],
    screens: [
      screen("stakto", "replan", {
        en: "Going through yesterday’s unfinished tasks one card at a time",
        ru: "Разбор вчерашних невыполненных задач по одной карточке",
      }),
      screen("stakto", "day", {
        en: "A day on Stakto’s timeline, with tasks and the free time between them",
        ru: "День на таймлайне Stakto: задачи и свободное время между ними",
      }),
      screen("stakto", "focus", {
        en: "The focus screen, counting down the task in progress",
        ru: "Экран фокуса с обратным отсчётом текущей задачи",
      }),
    ],
  },
];
