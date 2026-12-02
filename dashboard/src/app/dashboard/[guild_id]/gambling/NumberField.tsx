'use client';

import { useEffect, useState } from 'react';

/**
 * 数字の入力欄。入力中の文字（空欄や「0.」など）はそのまま見せ、打つたびに onChange で親に知らせる。
 * 親の値で毎回書き換えると、消したり打ち直したりできなくなるため。
 */
export default function NumberField({ value, onChange, className, step, min, max }: {
  value: string | number;
  onChange: (text: string) => void;
  className?: string;
  step?: string;
  min?: string;
  max?: string;
}) {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(String(value));
  }, [value, focused]);
  return (
    <input
      type="number"
      inputMode="decimal"
      step={step}
      min={min}
      max={max}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value);
      }}
      className={className}
    />
  );
}
