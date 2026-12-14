import type { RefObject } from "react";
import {
  getTodayIsoDate,
  INVALID_BIRTH_DATE_MESSAGE,
  MIN_BIRTH_DATE,
  validateBirthDate,
} from "../utils/labels";

interface BirthDateInputProps {
  value: string;
  error: string | null;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
  onValueChange: (value: string) => void;
  onErrorChange: (error: string | null) => void;
  onInvalidSubmit?: (message: string) => void;
}

/**
 * Shared birth date input with client-side range/calendar validation and inline Polish error feedback.
 */
export function BirthDateInput({
  value,
  error,
  inputRef,
  className,
  onValueChange,
  onErrorChange,
  onInvalidSubmit,
}: BirthDateInputProps) {
  return (
    <>
      <input
        ref={inputRef}
        className={className}
        type="date"
        min={MIN_BIRTH_DATE}
        max={getTodayIsoDate()}
        value={value}
        onChange={(e) => {
          const nextValue = e.target.value;
          onValueChange(nextValue);
          if (error && !validateBirthDate(nextValue, e.target.validity.badInput)) {
            onErrorChange(null);
          }
        }}
        onInput={(e) => {
          if (
            error &&
            !e.currentTarget.validity.badInput &&
            !e.currentTarget.value
          ) {
            onErrorChange(null);
          }
        }}
        onBlur={(e) => {
          onErrorChange(
            validateBirthDate(
              e.currentTarget.value,
              e.currentTarget.validity.badInput
            )
          );
        }}
        onInvalid={(e) => {
          e.preventDefault();
          const message =
            validateBirthDate(
              e.currentTarget.value,
              e.currentTarget.validity.badInput
            ) ?? INVALID_BIRTH_DATE_MESSAGE;
          onErrorChange(message);
          onInvalidSubmit?.(message);
        }}
      />
      {error && <div className="field-error-msg">{error}</div>}
    </>
  );
}
