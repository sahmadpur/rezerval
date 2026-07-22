"use client";

import { businessRegistrationSchema, type BusinessRegistrationRequest } from "@rezerval/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import type { BusinessLegalStepValues } from "@/components/business/step-business-legal";
import { StepBusinessLegal } from "@/components/business/step-business-legal";
import type { PoliciesPlanStepValues } from "@/components/business/step-policies-plan";
import { StepPoliciesPlan } from "@/components/business/step-policies-plan";
import { StepReview } from "@/components/business/step-review";
import type { ServiceRow, ServicesStepValues } from "@/components/business/step-services";
import { StepServices } from "@/components/business/step-services";
import type { StaffRow } from "@/components/business/step-staff";
import { StepStaff } from "@/components/business/step-staff";
import type { WorkingHoursRow } from "@/components/business/step-working-hours";
import { defaultWorkingHoursRows, StepWorkingHours } from "@/components/business/step-working-hours";
import { WizardProgress, type WizardStepKey } from "@/components/business/wizard-progress";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link, useRouter } from "@/i18n/navigation";
import { ApiError, apiFetch } from "@/lib/api";

interface WizardState {
  businessLegal?: BusinessLegalStepValues;
  services: ServicesStepValues["services"];
  workingHoursRows: WorkingHoursRow[];
  staff: StaffRow[];
  policiesPlan?: PoliciesPlanStepValues;
}

function workingHoursRowsToPayload(rows: WorkingHoursRow[]): BusinessRegistrationRequest["workingHours"] {
  return rows
    .filter((row) => row.enabled)
    .map((row) => ({
      weekday: row.weekday,
      startMin: row.startMin,
      endMin: row.endMin,
      ...(row.breakEnabled
        ? { breakStartMin: row.breakStartMin, breakEndMin: row.breakEndMin }
        : {}),
    }));
}

/** Strips the client-only `uid` before the service rows go over the wire. */
function toApiServices(services: ServiceRow[]): BusinessRegistrationRequest["services"] {
  return services.map((service) => ({
    nameAz: service.nameAz,
    nameRu: service.nameRu,
    nameEn: service.nameEn,
    durationMin: service.durationMin,
    priceAzn: service.priceAzn,
    bufferMin: service.bufferMin,
  }));
}

/**
 * Maps each staff member's `serviceUids` to the *current* index of that
 * service in `services`. A uid that no longer matches any current service
 * (its row was removed on the services step) is silently dropped rather
 * than carried over as a stale/out-of-range positional index.
 */
function toApiStaff(
  staff: StaffRow[],
  services: ServiceRow[],
): NonNullable<BusinessRegistrationRequest["staff"]> {
  const indexByUid = new Map(services.map((service, index) => [service.uid, index]));
  return staff.map((member) => ({
    name: member.name,
    serviceIndexes: member.serviceUids
      .map((uid) => indexByUid.get(uid))
      .filter((index): index is number => index !== undefined),
  }));
}

/** Drops any staff `serviceUids` that no longer reference a current service. */
function reconcileStaffWithServices(staff: StaffRow[], services: ServiceRow[]): StaffRow[] {
  const validUids = new Set(services.map((service) => service.uid));
  return staff.map((member) => ({
    ...member,
    serviceUids: member.serviceUids.filter((uid) => validUids.has(uid)),
  }));
}

export function BusinessRegisterWizard() {
  const t = useTranslations("business.register");
  const tCommon = useTranslations("common");
  const router = useRouter();

  const [step, setStep] = useState<WizardStepKey>("businessLegal");
  const [state, setState] = useState<WizardState>({
    services: [],
    workingHoursRows: defaultWorkingHoursRows(),
    staff: [],
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [alreadyOwnBusiness, setAlreadyOwnBusiness] = useState(false);

  async function handleFinalSubmit() {
    if (!state.businessLegal || !state.policiesPlan) return;

    const payload: BusinessRegistrationRequest = {
      ...state.businessLegal,
      services: toApiServices(state.services),
      workingHours: workingHoursRowsToPayload(state.workingHoursRows),
      staff: toApiStaff(state.staff, state.services),
      ...state.policiesPlan,
    };

    const parsed = businessRegistrationSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(tCommon("genericError"));
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setAlreadyOwnBusiness(false);
    try {
      const res = await apiFetch<{ business: { id: string; slug: string } }>("/businesses", {
        method: "POST",
        body: JSON.stringify(parsed.data),
      });
      toast.success(t("successToast", { slug: res.business.slug }));
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        setAlreadyOwnBusiness(true);
      } else {
        const message = err instanceof ApiError ? err.message : tCommon("genericError");
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (alreadyOwnBusiness) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
        <Card>
          <CardContent className="flex flex-col gap-3 py-6 text-center">
            <p>{t("alreadyOwnBusiness")}</p>
            <Link href="/dashboard" className="font-medium text-foreground hover:underline">
              {t("goToDashboard")}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const reviewData: BusinessRegistrationRequest | null =
    step === "review" && state.businessLegal && state.policiesPlan
      ? {
          ...state.businessLegal,
          services: toApiServices(state.services),
          workingHours: workingHoursRowsToPayload(state.workingHoursRows),
          staff: toApiStaff(state.staff, state.services),
          ...state.policiesPlan,
        }
      : null;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-col gap-3">
        <h1 className="font-heading text-2xl font-semibold tracking-tight">{t("pageTitle")}</h1>
        <WizardProgress currentStep={step} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="font-heading">{t(`${step}.title`)}</CardTitle>
          <CardDescription>{t(`${step}.description`)}</CardDescription>
        </CardHeader>
        <CardContent className="py-4">
          {step === "businessLegal" && (
            <StepBusinessLegal
              defaultValues={state.businessLegal}
              onNext={(data) => {
                setState((prev) => ({ ...prev, businessLegal: data }));
                setStep("services");
              }}
            />
          )}

          {step === "services" && (
            <StepServices
              defaultValues={{ services: state.services }}
              onNext={(data) => {
                setState((prev) => ({
                  ...prev,
                  services: data.services,
                  // Drop any staff → service links whose row was removed or
                  // whose service was deleted here, so the staff step and
                  // review screen never show/submit a stale reference.
                  staff: reconcileStaffWithServices(prev.staff, data.services),
                }));
                setStep("workingHours");
              }}
              onBack={() => setStep("businessLegal")}
            />
          )}

          {step === "workingHours" && (
            <StepWorkingHours
              defaultValues={state.workingHoursRows}
              onNext={(rows) => {
                setState((prev) => ({ ...prev, workingHoursRows: rows }));
                setStep("staff");
              }}
              onBack={() => setStep("services")}
            />
          )}

          {step === "staff" && (
            <StepStaff
              defaultValues={state.staff}
              services={state.services}
              onNext={(data) => {
                setState((prev) => ({ ...prev, staff: data.staff }));
                setStep("policiesPlan");
              }}
              onBack={() => setStep("workingHours")}
            />
          )}

          {step === "policiesPlan" && (
            <StepPoliciesPlan
              defaultValues={state.policiesPlan}
              onNext={(data) => {
                setState((prev) => ({ ...prev, policiesPlan: data }));
                setStep("review");
              }}
              onBack={() => setStep("staff")}
            />
          )}

          {step === "review" && reviewData && (
            <StepReview
              data={reviewData}
              submitting={submitting}
              errorMessage={errorMessage}
              onEditStep={(target) => setStep(target)}
              onBack={() => setStep("policiesPlan")}
              onSubmit={handleFinalSubmit}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
