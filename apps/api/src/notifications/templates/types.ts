import type { Locale } from '@prisma/client';

export type TemplateParams = Record<string, unknown>;

/** One locale's rendering functions for a given template type. */
export type TemplateRenderer<P extends TemplateParams = TemplateParams> = {
  subject: (params: P) => string;
  html: (params: P) => string;
};

/** A template type's renderers, required for all three locales. */
export type LocalizedTemplate<P extends TemplateParams = TemplateParams> =
  Record<Locale, TemplateRenderer<P>>;

export type RenderedTemplate = {
  subject: string;
  html: string;
};
