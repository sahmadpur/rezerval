"use client";

import { businessRegistrationSchema } from "@rezerval/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";

import { PhoneInput } from "@/components/auth/phone-input";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiFetch } from "@/lib/api";

import type { BusinessOwnerDto, ProfilePatch } from "./types";

// Fields that overlap with the registration wizard reuse its validation
// rules directly so client-side checks never drift from the API contract.
const profileFormSchema = businessRegistrationSchema.pick({
  publicName: true,
  contactFullName: true,
  phone: true,
  email: true,
  city: true,
  street: true,
  descriptionAz: true,
  descriptionRu: true,
  descriptionEn: true,
});

type ProfileFormValues = z.infer<typeof profileFormSchema>;

export interface ProfileTabProps {
  business: BusinessOwnerDto;
  onSaved: (patch: ProfilePatch) => void;
}

export function ProfileTab({ business, onSaved }: ProfileTabProps) {
  const t = useTranslations("businessSettings.profile");
  const tCommon = useTranslations("common");
  const [submitting, setSubmitting] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: {
      publicName: business.publicName,
      contactFullName: business.contactFullName,
      phone: business.phone,
      email: business.email,
      city: business.city,
      street: business.street,
      descriptionAz: business.descriptionAz ?? "",
      descriptionRu: business.descriptionRu ?? "",
      descriptionEn: business.descriptionEn ?? "",
    },
  });

  const submit = handleSubmit(async (data) => {
    setSubmitting(true);
    try {
      const patch: ProfilePatch = {
        ...data,
        lat: business.lat ?? undefined,
        lng: business.lng ?? undefined,
        logoPath: business.logoPath ?? undefined,
      };
      await apiFetch<void>("/businesses/mine", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      toast.success(t("savedToast"));
      onSaved(patch);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : tCommon("genericError"));
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="profile-publicName">{t("publicNameLabel")}</Label>
            <Input
              id="profile-publicName"
              aria-invalid={!!errors.publicName}
              {...register("publicName")}
            />
            {errors.publicName && (
              <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="profile-contactFullName">{t("contactFullNameLabel")}</Label>
            <Input
              id="profile-contactFullName"
              aria-invalid={!!errors.contactFullName}
              {...register("contactFullName")}
            />
            {errors.contactFullName && (
              <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-phone">{t("phoneLabel")}</Label>
              <Controller
                control={control}
                name="phone"
                render={({ field }) => (
                  <PhoneInput
                    id="profile-phone"
                    aria-invalid={!!errors.phone}
                    value={field.value}
                    onValueChange={field.onChange}
                  />
                )}
              />
              {errors.phone && (
                <p className="text-sm text-destructive">{tCommon("invalidPhone")}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-email">{t("emailLabel")}</Label>
              <Input
                id="profile-email"
                type="email"
                aria-invalid={!!errors.email}
                {...register("email")}
              />
              {errors.email && (
                <p className="text-sm text-destructive">{tCommon("invalidEmail")}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-city">{t("cityLabel")}</Label>
              <Input id="profile-city" aria-invalid={!!errors.city} {...register("city")} />
              {errors.city && (
                <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="profile-street">{t("streetLabel")}</Label>
              <Input id="profile-street" aria-invalid={!!errors.street} {...register("street")} />
              {errors.street && (
                <p className="text-sm text-destructive">{tCommon("requiredField")}</p>
              )}
            </div>
          </div>

          <Accordion>
            <AccordionItem value="descriptions">
              <AccordionTrigger>{t("descriptionsTitle")}</AccordionTrigger>
              <AccordionContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="profile-descriptionAz">{t("descriptionAzLabel")}</Label>
                  <Textarea id="profile-descriptionAz" {...register("descriptionAz")} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="profile-descriptionRu">{t("descriptionRuLabel")}</Label>
                  <Textarea id="profile-descriptionRu" {...register("descriptionRu")} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="profile-descriptionEn">{t("descriptionEnLabel")}</Label>
                  <Textarea id="profile-descriptionEn" {...register("descriptionEn")} />
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>

      <Button type="submit" disabled={submitting} className="self-start">
        {t("save")}
      </Button>
    </form>
  );
}
