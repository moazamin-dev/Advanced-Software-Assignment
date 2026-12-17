import { registerDecorator, ValidationOptions } from 'class-validator';
import { Money } from '../money/money';

const EGYPT_MOBILE_REGEX = /^01[0125]\d{8}$/;

export function normalizeEgyptianMobile(raw: string): string {
  const stripped = raw.replace(/[\s-]+/g, '');
  if (stripped.startsWith('+20')) {
    return `0${stripped.slice(3)}`;
  }
  if (stripped.startsWith('0020')) {
    return `0${stripped.slice(4)}`;
  }
  return stripped;
}

export function isEgyptianMobile(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  return EGYPT_MOBILE_REGEX.test(normalizeEgyptianMobile(value));
}

export function isEgpAmount(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (/[eE]/.test(trimmed)) {
    return false;
  }
  try {
    const money = Money.from(trimmed);
    return money.gt(Money.zero());
  } catch {
    return false;
  }
}

export function IsEgyptianMobile(options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isEgyptianMobile',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'mobile must be a valid Egyptian mobile number',
        ...options,
      },
      validator: {
        validate(value: unknown): boolean {
          return isEgyptianMobile(value);
        },
      },
    });
  };
}

export function IsEgpAmount(options?: ValidationOptions): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isEgpAmount',
      target: object.constructor,
      propertyName: String(propertyName),
      options: {
        message: 'amount must be a positive decimal string with at most 2 decimal places',
        ...options,
      },
      validator: {
        validate(value: unknown): boolean {
          return isEgpAmount(value);
        },
      },
    });
  };
}
