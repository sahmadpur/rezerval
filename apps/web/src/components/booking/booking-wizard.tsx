"use client";

import { finSchema } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AuthModal } from "@/components/booking/auth-modal";
import { DateStrip, nextBakuDates } from "@/components/booking/date-strip";
import { SlotButton, SlotGrid } from "@/components/booking/slot-grid";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";
import {
  clearBookingSelection,
  loadBookingSelection,
  saveBookingSelection,
  type BookingSelection,
} from "@/lib/booking-selection-storage";
import { useAvailabilitySummary } from "@/lib/use-availability-summary";
import { formatAzn, formatDdMmYyyy, formatTimeHHmm } from "@/lib/format";
import type {
  AvailabilitySlot,
  BookingCreatePayload,
  BookingResponse,
  BusinessProfile,
  SlotTakenDetails,
} from "@/lib/public-types";
import { cn } from "@/lib/utils";

type Step = "service" | "staff" | "date" | "confirm" | "success";

/** Wizard sequence for the numbered progress (§4.5); "success" replaces the
 * whole layout and has no progress entry. */
const STEP_ORDER = ["service", "staff", "date", "confirm"] as const;

export interface BookingWizardProps {
  slug: string;
  business: BusinessProfile;
  /** Preselected service id, e.g. from `?serviceId=` on the business page's "Book" link. */
  initialServiceId?: string;
}

/** `staffId` is ambiguous on its own ("not chosen yet" vs "anyone"); this
 * derives the initial step from whatever a restored/prefilled selection has. */
function deriveInitialStep(selection: BookingSelection, business: BusinessProfile): Step {
  const serviceValid = !!selection.serviceId && business.services.some((s) => s.id === selection.serviceId);
  if (!serviceValid) return "service";
  const staffChosen = selection.anyStaff || !!selection.staffId;
  if (!staffChosen) return "staff";
  if (selection.startsAtIso) return "confirm";
  return "date";
}

/** Numbered step progress (1 Service · 2 Staff · 3 Time · 4 Confirm):
 * current = solid cobalt, done = tinted cobalt with a check, upcoming =
 * muted. Plain list semantics -- the step *headings* (h2) stay the e2e
 * anchors; this is orientation chrome. */
function StepProgress({ current }: { current: number }) {
  const t = useTranslations("public.booking");
  const labels = [
    t("progressService"),
    t("progressStaff"),
    t("progressTime"),
    t("progressConfirm"),
  ];

  return (
    <ol aria-label={t("progressLabel")} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {labels.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li
            key={label}
            aria-current={active ? "step" : undefined}
            className="flex items-center gap-3"
          >
            <span className="flex items-center gap-2">
              <span
                className={cn(
                  "tnum flex size-6 items-center justify-center rounded-full text-xs font-medium",
                  active && "bg-primary text-primary-foreground",
                  done && "bg-primary/15 text-primary",
                  !active && !done && "bg-muted text-muted-foreground",
                )}
              >
                {done ? (
                  <svg viewBox="0 0 12 12" className="size-3" fill="none" aria-hidden>
                    <path
                      d="M2.5 6.5 5 8.75 9.5 3.5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  "text-xs font-medium",
                  active ? "text-foreground" : "text-muted-foreground",
                  !active && "hidden sm:inline",
                )}
              >
                {label}
              </span>
            </span>
            {index < labels.length - 1 && (
              <span className="hidden h-px w-6 bg-border sm:block" aria-hidden />
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function BookingWizard({ slug, business, initialServiceId }: BookingWizardProps) {
  const t = useTranslations("public.booking");
  const tBusinessPage = useTranslations("public.businessPage");
  const tCommon = useTranslations("common");

  const [selection, setSelection] = useState<BookingSelection>(() => {
    const restored = loadBookingSelection(slug);
    if (restored && restored.serviceId && business.services.some((s) => s.id === restored.serviceId)) {
      return restored;
    }
    if (initialServiceId && business.services.some((s) => s.id === initialServiceId)) {
      return { serviceId: initialServiceId };
    }
    return {};
  });
  const [step, setStep] = useState<Step>(() => deriveInitialStep(selection, business));
  const [notAccepting, setNotAccepting] = useState(false);
  const [alternatives, setAlternatives] = useState<AvailabilitySlot[] | null>(null);
  const [finRequired, setFinRequired] = useState(false);
  const [fin, setFin] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bookingResult, setBookingResult] = useState<BookingResponse | null>(null);

  // Persist on every change (Task 3.4: sessionStorage restore across the
  // auth-modal round trip / a Google-redirect-and-back navigation).
  useEffect(() => {
    if (step === "success") return;
    saveBookingSelection(slug, selection);
  }, [slug, selection, step]);

  const service = business.services.find((s) => s.id === selection.serviceId) ?? null;
  const staff = selection.staffId ? business.staff.find((m) => m.id === selection.staffId) ?? null : null;
  const staffChosen = selection.anyStaff || !!selection.staffId;
  const date = selection.date ?? nextBakuDates(1)[0];

  // Availability dots for the date strip + the slot grid's "jump to next
  // available date" CTA (§ redesign) -- one fetch covering the whole
  // 14-day range, shared by both siblings rather than each fetching its
  // own copy. Only relevant on the "date" step itself (the hook no-ops
  // without a `serviceId`), so other steps don't fire it needlessly.
  const availability = useAvailabilitySummary(
    slug,
    step === "date" ? service?.id ?? "" : "",
    nextBakuDates(),
    selection.staffId,
  );

  function selectService(serviceId: string) {
    setSelection({ serviceId });
    setAlternatives(null);
    setFinRequired(false);
    setStep("staff");
  }

  function selectStaff(staffId: string | undefined) {
    setSelection((prev) => ({
      ...prev,
      staffId,
      anyStaff: staffId === undefined,
      date: prev.date ?? nextBakuDates(1)[0],
      startsAtIso: undefined,
      endsAtIso: undefined,
    }));
    setAlternatives(null);
    setStep("date");
  }

  function selectDate(nextDate: string) {
    setSelection((prev) => ({ ...prev, date: nextDate, startsAtIso: undefined, endsAtIso: undefined }));
    setAlternatives(null);
  }

  function selectSlot(slot: AvailabilitySlot) {
    setSelection((prev) => ({ ...prev, startsAtIso: slot.startsAtIso, endsAtIso: slot.endsAtIso }));
    setAlternatives(null);
    setFinRequired(false);
    setStep("confirm");
  }

  function selectAlternative(slot: AvailabilitySlot) {
    setSelection((prev) => ({ ...prev, startsAtIso: slot.startsAtIso, endsAtIso: slot.endsAtIso }));
    setAlternatives(null);
  }

  async function handleConfirm() {
    if (!service || !selection.startsAtIso) return;

    setSubmitting(true);
    try {
      const payload: BookingCreatePayload = {
        businessSlug: slug,
        serviceId: service.id,
        startsAtIso: selection.startsAtIso,
        ...(selection.staffId ? { staffId: selection.staffId } : {}),
        ...(finRequired && fin ? { fin } : {}),
      };
      const result = await apiFetch<BookingResponse>("/bookings", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      clearBookingSelection(slug);
      setBookingResult(result);
      setStep("success");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.statusCode === 401) {
          setAuthModalOpen(true);
          return;
        }
        if (err.statusCode === 400 && err.error === "FIN_REQUIRED") {
          setFinRequired(true);
          return;
        }
        if (err.statusCode === 409 && err.error === "SLOT_TAKEN") {
          const details = err.details as SlotTakenDetails | undefined;
          toast.error(t("slotTakenError"));
          setAlternatives(details?.alternatives ?? []);
          setSelection((prev) => ({ ...prev, startsAtIso: undefined, endsAtIso: undefined }));
          return;
        }
        if (err.statusCode === 409 && err.error === "NOT_ACCEPTING") {
          toast.error(t("notAcceptingError"));
          setNotAccepting(true);
          return;
        }
        toast.error(err.message || tCommon("genericError"));
        return;
      }
      toast.error(tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  }

  if (notAccepting) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
        <Card>
          <CardContent className="flex flex-col gap-3 py-6 text-center">
            <p className="text-sm text-destructive">{t("notAcceptingError")}</p>
            <Link href={`/b/${slug}`} className="text-sm font-medium text-foreground hover:underline">
              {t("backToBusinessCta")}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (step === "success" && bookingResult) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
        <Card>
          <CardContent className="flex flex-col gap-3 py-6">
            <h1 className="font-heading text-xl font-semibold tracking-tight">{t("successTitle")}</h1>
            <p className="text-sm text-muted-foreground">{t("successDescription")}</p>
            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryService")}</dt>
                <dd>{service?.name}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryDate")}</dt>
                <dd className="tnum font-medium">{formatDdMmYyyy(bookingResult.startsAtIso)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryTime")}</dt>
                <dd className="font-heading tnum font-medium">
                  {formatTimeHHmm(bookingResult.startsAtIso)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryPrice")}</dt>
                <dd className="tnum font-medium">{formatAzn(bookingResult.priceAzn)}</dd>
              </div>
            </dl>
            <div className="mt-2 flex flex-col gap-2">
              <Link
                href="/appointments"
                className="text-center text-sm font-medium text-primary hover:underline"
              >
                {t("viewAppointmentsCta")}
              </Link>
              <Link
                href={`/b/${slug}`}
                className="text-center text-sm text-muted-foreground hover:underline"
              >
                {t("backToBusinessCta")}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const finValid = !finRequired || finSchema.safeParse(fin).success;
  const currentStepIndex = STEP_ORDER.indexOf(step as (typeof STEP_ORDER)[number]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8">
      <StepProgress current={currentStepIndex} />

      <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10">
        {/*
         * Summary rail (§4.5): business name + selections accumulating as
         * chosen, running price in tabular figures. One DOM node -- a
         * compact top strip on mobile, a sticky left rail on desktop.
         */}
        <aside className="flex min-w-0 flex-col gap-1.5 rounded-xl bg-card p-4 text-sm ring-1 ring-foreground/10 lg:sticky lg:top-20 lg:p-5">
          <h1 className="font-heading text-base font-semibold tracking-tight lg:text-lg">
            {business.publicName}
          </h1>
          {(service || staffChosen || selection.startsAtIso) && (
            <dl className="mt-1 flex flex-col gap-1">
              {service && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{t("summaryService")}</dt>
                  <dd className="text-right font-medium">{service.name}</dd>
                </div>
              )}
              {staffChosen && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{t("summaryStaff")}</dt>
                  <dd className="text-right font-medium">{staff ? staff.name : t("anyStaff")}</dd>
                </div>
              )}
              {selection.startsAtIso && (
                <>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t("summaryDate")}</dt>
                    <dd className="tnum text-right font-medium">
                      {formatDdMmYyyy(selection.startsAtIso)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t("summaryTime")}</dt>
                    <dd className="font-heading tnum text-right font-medium">
                      {formatTimeHHmm(selection.startsAtIso)}
                    </dd>
                  </div>
                </>
              )}
            </dl>
          )}
          {service && (
            <div className="mt-2 flex items-baseline justify-between gap-3 border-t pt-2.5">
              <span className="text-muted-foreground">{t("summaryPrice")}</span>
              <span className="font-heading tnum font-semibold">{formatAzn(service.priceAzn)}</span>
            </div>
          )}
        </aside>

        <div className="flex min-w-0 flex-col gap-4">
          {step === "service" && (
            <div className="flex flex-col gap-3">
              <h2 className="font-heading text-lg font-semibold tracking-tight">
                {t("stepServiceTitle")}
              </h2>
              <div className="divide-y overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
                {business.services.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="font-heading font-medium">{s.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {tBusinessPage("durationValue", { minutes: s.durationMin })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-4">
                      <span className="tnum text-sm font-medium">{formatAzn(s.priceAzn)}</span>
                      <Button type="button" size="sm" onClick={() => selectService(s.id)}>
                        {tCommon("continue")}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === "staff" && service && (
            <div className="flex flex-col gap-3">
              <h2 className="font-heading text-lg font-semibold tracking-tight">
                {t("stepStaffTitle")}
              </h2>
              <Button
                type="button"
                variant="outline"
                className="h-10 justify-start"
                onClick={() => selectStaff(undefined)}
              >
                {t("anyStaff")}
              </Button>
              {business.staff.map((member) => (
                <Button
                  key={member.id}
                  type="button"
                  variant="outline"
                  className="h-10 justify-start"
                  onClick={() => selectStaff(member.id)}
                >
                  {member.name}
                </Button>
              ))}
              <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setStep("service")}>
                {tCommon("back")}
              </Button>
            </div>
          )}

          {step === "date" && service && (
            <div className="flex flex-col gap-4">
              <h2 className="font-heading text-lg font-semibold tracking-tight">
                {t("stepDateTitle")}
              </h2>
              <DateStrip
                selected={date}
                onSelect={selectDate}
                unavailableDates={availability.unavailableDates}
                nextAvailableDate={availability.nextAvailableDate}
              />
              <SlotGrid
                slug={slug}
                serviceId={service.id}
                date={date}
                staffId={selection.staffId}
                selectedStartsAtIso={selection.startsAtIso}
                onSelect={selectSlot}
                nextAvailableDate={availability.nextAvailableDate}
                onJumpToDate={selectDate}
              />
              <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setStep("staff")}>
                {tCommon("back")}
              </Button>
            </div>
          )}

          {step === "confirm" && service && (
            <div className="flex flex-col gap-4">
              <h2 className="font-heading text-lg font-semibold tracking-tight">
                {t("stepConfirmTitle")}
              </h2>
              {selection.startsAtIso && (
                <Card>
                  <CardContent className="flex flex-col gap-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("summaryService")}</span>
                      <span className="font-medium">{service.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("summaryStaff")}</span>
                      <span className="font-medium">{staff ? staff.name : t("anyStaff")}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("summaryDate")}</span>
                      <span className="tnum font-medium">{formatDdMmYyyy(selection.startsAtIso)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">{t("summaryTime")}</span>
                      <span className="font-heading tnum font-medium">
                        {formatTimeHHmm(selection.startsAtIso)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t pt-2">
                      <span className="text-muted-foreground">{t("summaryPrice")}</span>
                      <span className="tnum font-semibold">{formatAzn(service.priceAzn)}</span>
                    </div>
                  </CardContent>
                </Card>
              )}

              {alternatives && (
                <div className="flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">{t("alternativesTitle")}</p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {alternatives.map((slot) => (
                      <SlotButton
                        key={`${slot.startsAtIso}-${slot.staffId ?? "any"}`}
                        slot={slot}
                        onSelect={selectAlternative}
                      />
                    ))}
                  </div>
                </div>
              )}

              {finRequired && (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="booking-fin">{t("finLabel")}</Label>
                  <Input
                    id="booking-fin"
                    placeholder={t("finPlaceholder")}
                    value={fin}
                    onChange={(e) => setFin(e.target.value.toUpperCase())}
                    aria-invalid={!finValid}
                  />
                  <p className="text-sm text-muted-foreground">{t("finHint")}</p>
                  {!finValid && fin.length > 0 && (
                    <p className="text-sm text-destructive">{t("invalidFin")}</p>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2 sm:max-w-xs">
                <Button
                  type="button"
                  disabled={
                    submitting ||
                    !selection.startsAtIso ||
                    !finValid ||
                    (finRequired && fin.length === 0)
                  }
                  onClick={handleConfirm}
                >
                  {t("confirmCta")}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setStep("date")}>
                  {t("changeSlotCta")}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      <AuthModal
        open={authModalOpen}
        onOpenChange={setAuthModalOpen}
        onAuthenticated={() => {
          setAuthModalOpen(false);
          void handleConfirm();
        }}
      />
    </div>
  );
}
