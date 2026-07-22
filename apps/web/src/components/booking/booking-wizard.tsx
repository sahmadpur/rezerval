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
import { formatAzn, formatDdMmYyyy, formatTimeHHmm } from "@/lib/format";
import type {
  AvailabilitySlot,
  BookingCreatePayload,
  BookingResponse,
  BusinessProfile,
  SlotTakenDetails,
} from "@/lib/public-types";

type Step = "service" | "staff" | "date" | "confirm" | "success";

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
  const date = selection.date ?? nextBakuDates(1)[0];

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
            <h1 className="font-heading text-xl font-medium">{t("successTitle")}</h1>
            <p className="text-sm text-muted-foreground">{t("successDescription")}</p>
            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryService")}</dt>
                <dd>{service?.name}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryDate")}</dt>
                <dd className="font-ledger">{formatDdMmYyyy(bookingResult.startsAtIso)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryTime")}</dt>
                <dd className="font-ledger">{formatTimeHHmm(bookingResult.startsAtIso)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("summaryPrice")}</dt>
                <dd className="font-ledger">{formatAzn(bookingResult.priceAzn)}</dd>
              </div>
            </dl>
            <div className="mt-2 flex flex-col gap-2">
              <Link
                href="/appointments"
                className="text-center text-sm font-medium text-foreground hover:underline"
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

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="font-heading text-2xl font-medium tracking-tight">{business.publicName}</h1>

      {step === "service" && (
        <div className="flex flex-col gap-3">
          <h2 className="text-base font-medium">{t("stepServiceTitle")}</h2>
          {business.services.map((s) => (
            <Card key={s.id}>
              <CardContent className="flex items-center justify-between gap-3 py-4">
                <div>
                  <p className="font-heading font-medium">{s.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {tBusinessPage("durationValue", { minutes: s.durationMin })} &middot;{" "}
                    <span className="font-ledger">{formatAzn(s.priceAzn)}</span>
                  </p>
                </div>
                <Button type="button" size="sm" onClick={() => selectService(s.id)}>
                  {tCommon("continue")}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {step === "staff" && service && (
        <div className="flex flex-col gap-3">
          <h2 className="text-base font-medium">{t("stepStaffTitle")}</h2>
          <Button type="button" variant="outline" className="justify-start" onClick={() => selectStaff(undefined)}>
            {t("anyStaff")}
          </Button>
          {business.staff.map((member) => (
            <Button
              key={member.id}
              type="button"
              variant="outline"
              className="justify-start"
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
          <h2 className="text-base font-medium">{t("stepDateTitle")}</h2>
          <DateStrip selected={date} onSelect={selectDate} />
          <SlotGrid
            slug={slug}
            serviceId={service.id}
            date={date}
            staffId={selection.staffId}
            selectedStartsAtIso={selection.startsAtIso}
            onSelect={selectSlot}
          />
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setStep("staff")}>
            {tCommon("back")}
          </Button>
        </div>
      )}

      {step === "confirm" && service && (
        <div className="flex flex-col gap-4">
          <h2 className="text-base font-medium">{t("stepConfirmTitle")}</h2>
          {selection.startsAtIso && (
            <Card>
              <CardContent className="flex flex-col gap-2 py-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("summaryService")}</span>
                  <span>{service.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("summaryStaff")}</span>
                  <span>{staff ? staff.name : t("anyStaff")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("summaryDate")}</span>
                  <span className="font-ledger">{formatDdMmYyyy(selection.startsAtIso)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("summaryTime")}</span>
                  <span className="font-ledger">{formatTimeHHmm(selection.startsAtIso)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t("summaryPrice")}</span>
                  <span className="font-ledger">{formatAzn(service.priceAzn)}</span>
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

          <div className="flex flex-col gap-2">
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
