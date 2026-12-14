"use client";

import { useId, useRef, useState, type ComponentProps, type FormHTMLAttributes, type ReactNode } from "react";
import {
  Controller, FormProvider, type Control, type ControllerRenderProps, type FieldPath, type FieldPathByValue,
  type FieldValues, type SubmitHandler, type UseFormReturn,
} from "react-hook-form";
import { Field, FieldLabel, FieldDescription, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

export type OfficeFormProps<Input extends FieldValues, Output extends FieldValues = Input> =
  Omit<FormHTMLAttributes<HTMLFormElement>, "onSubmit"> & {
    form: UseFormReturn<Input, unknown, Output>;
    onSubmit: SubmitHandler<Output>;
  };

export function OfficeForm<Input extends FieldValues, Output extends FieldValues = Input>({ form, onSubmit, children, ...props }: OfficeFormProps<Input, Output>) {
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  return <FormProvider {...form}>
    <form {...props} noValidate onSubmit={form.handleSubmit(async (data, event) => {
      if (submitting.current) return;
      submitting.current = true;
      setError(null); form.clearErrors("root.submit");
      try { await onSubmit(data, event); }
      catch (failure) {
        const message = failure instanceof Error ? failure.message : "提交失败，请核对后重试";
        setError(message); form.setError("root.submit", { type: "server", message });
      } finally { submitting.current = false; }
    })} aria-busy={form.formState.isSubmitting}>
      <fieldset disabled={form.formState.isSubmitting} className="min-w-0 space-y-5">
        {children}
      </fieldset>
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
    </form>
  </FormProvider>;
}

export type OfficeFieldProps<T extends FieldValues, Output extends FieldValues = T> = {
  control: Control<T, unknown, Output>;
  name: FieldPath<T>;
  label: ReactNode;
  description?: ReactNode;
  render: (props: { field: ControllerRenderProps<T, FieldPath<T>>; id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode;
};

export function OfficeField<T extends FieldValues, Output extends FieldValues = T>({ control, name, label, description, render }: OfficeFieldProps<T, Output>) {
  const id = useId();
  return <Controller control={control} name={name} render={({ field, fieldState }) => <Field data-invalid={fieldState.invalid}>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    {render({ field, id, "aria-invalid": fieldState.invalid, "aria-describedby": [description ? `${id}-description` : "", fieldState.error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined })}
    {description ? <FieldDescription id={`${id}-description`}>{description}</FieldDescription> : null}
    <FieldError id={`${id}-error`} errors={[fieldState.error]} />
  </Field>} />;
}

type SimpleFieldProps<T extends FieldValues, Output extends FieldValues> = Omit<OfficeFieldProps<T, Output>, "render" | "name"> & {
  name: FieldPathByValue<T, string | null | undefined>;
  placeholder?: string;
  disabled?: boolean;
};

export function InputField<T extends FieldValues, Output extends FieldValues = T>({ type = "text", ...props }: SimpleFieldProps<T, Output> & { type?: "text" | "email" | "tel" | "url" | "date"; inputMode?: "text" | "decimal" | "numeric" }) {
  const { placeholder, disabled, inputMode, ...fieldProps } = props;
  return <OfficeField {...fieldProps} render={({ field, ...accessibility }) =>
    <Input {...field} {...accessibility} type={type} inputMode={inputMode} value={String(field.value ?? "")} placeholder={placeholder} disabled={disabled} />
  } />;
}

export function TextareaField<T extends FieldValues, Output extends FieldValues = T>({ placeholder, disabled, ...props }: SimpleFieldProps<T, Output>) {
  return <OfficeField {...props} render={({ field, ...accessibility }) =>
    <Textarea {...field} {...accessibility} value={String(field.value ?? "")} placeholder={placeholder} disabled={disabled} />
  } />;
}

export function SelectField<T extends FieldValues, Output extends FieldValues = T>({ options, placeholder, disabled, ...props }: SimpleFieldProps<T, Output> & { options: readonly { value: string; label: string }[] }) {
  return <OfficeField {...props} render={({ field, ...accessibility }) =>
    <Select value={field.value == null ? null : String(field.value)} onValueChange={value => field.onChange(value)} name={field.name} disabled={disabled}
      items={options.map(option => ({ value: option.value, label: option.label }))}>
      <SelectTrigger {...accessibility} ref={field.ref} onBlur={field.onBlur} className="w-full">
        <SelectValue placeholder={placeholder ?? "请选择"} />
      </SelectTrigger>
      <SelectContent>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  } />;
}

export function SubmitButton({ submitting, children = "保存", ...props }: Omit<ComponentProps<typeof Button>, "type"> & { submitting: boolean }) {
  return <Button {...props} type="submit" disabled={submitting || props.disabled}>{submitting ? "提交中…" : children}</Button>;
}
