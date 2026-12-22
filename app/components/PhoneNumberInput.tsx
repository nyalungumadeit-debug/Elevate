'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  parsePhoneNumber,
  isValidPhoneNumber,
  AsYouType,
  getCountryCallingCode,
  getCountries,
  type CountryCode,
} from 'libphonenumber-js/max'

type PhoneNumberInputProps = {
  value: string
  onChange: (value: string) => void
  required?: boolean
  placeholder?: string
  defaultCountry?: CountryCode
}

export default function PhoneNumberInput({
  value,
  onChange,
  required = false,
  placeholder,
  defaultCountry = 'ZA',
}: PhoneNumberInputProps) {
  const [country, setCountry] = useState<CountryCode>(defaultCountry)
  const [touched, setTouched] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [displayValue, setDisplayValue] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames(['en'], { type: 'region' })

    return getCountries()
      .map((code) => ({
        code,
        name: names.of(code) || code,
        callingCode: getCountryCallingCode(code),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [])

  const selectedCountry = countries.find((item) => item.code === country)

  const filteredCountries = countries.filter((item) =>
    `${item.name} ${item.code} +${item.callingCode}`
      .toLowerCase()
      .includes(search.toLowerCase())
  )

  const examples: Partial<Record<CountryCode, string>> = {
    ZA: '082 123 4567',
    GB: '07123 456789',
    US: '(201) 555-0123',
    CA: '(416) 555-0123',
    NG: '0802 123 4567',
    KE: '0712 345678',
    ZW: '077 123 4567',
    BW: '71 123 456',
    IN: '098765 43210',
    AU: '0412 345 678',
    DE: '0151 23456789',
    FR: '06 12 34 56 78',
  }

  const phonePlaceholder =
    placeholder ||
    examples[country] ||
    `Phone number (+${getCountryCallingCode(country)})`

  const valid = value
  ? isValidPhoneNumber(value)
  : !required
  useEffect(() => {
    setDisplayValue((current) => {
      if (!value) return ''
      if (current === value) return current

      try {
        return parsePhoneNumber(value)?.formatNational() || value
      } catch {
        return value
      }
    })
  }, [value])

 

  function handleChange(input: string) {
    setDisplayValue(input)

    if (!input) {
      onChange('')
      return
    }

    try {
      const formatted = new AsYouType(country).input(input)
      setDisplayValue(formatted)

      const parsed = parsePhoneNumber(formatted, country)
      onChange(parsed?.isValid() ? parsed.number : formatted)
    } catch {
      onChange(input)
    }
  }

  function getFlag(code: string) {
    return String.fromCodePoint(
      ...code.split('').map((char) => 127397 + char.charCodeAt(0))
    )
  }

  const inputStyle = {
    boxSizing: 'border-box' as const,
    padding: '13px',
    border: '1px solid #34445e',
    borderRadius: '7px',
    background: '#0b1424',
    color: '#ffffff',
    fontSize: '15px',
    outline: 'none',
  }

  return (
    <div style={{ width: '100%' }}>
      <div
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'stretch',
          position: 'relative',
        }}
      >
        <div style={{ position: 'relative', width: '48%', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => {
              setIsOpen(!isOpen)
              setSearch('')
            }}
            style={{
              ...inputStyle,
              width: '100%',
              height: '100%',
              minHeight: '42px',
              padding: '10px 32px 10px 10px',
              textAlign: 'left',
              cursor: 'pointer',
              position: 'relative',
            }}
          >
            {mounted && selectedCountry
              ? `${getFlag(country)} ${selectedCountry.name} (+${selectedCountry.callingCode})`
              : `${country} (+${getCountryCallingCode(country)})`}

            <span
              style={{
                position: 'absolute',
                right: '11px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#8d9bb1',
                pointerEvents: 'none',
              }}
            >
              ⌄
            </span>
          </button>

          {mounted && isOpen && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                width: 'min(320px, 85vw)',
                maxHeight: '300px',
                overflowY: 'auto',
                background: '#0d1525',
                border: '1px solid #30476a',
                borderRadius: '6px',
                boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
                zIndex: 100,
                padding: '8px',
              }}
            >
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search country or code..."
                autoFocus
                style={{
                  ...inputStyle,
                  width: '100%',
                  marginBottom: '6px',
                }}
              />

              {filteredCountries.map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => {
                    setCountry(item.code)
                    setIsOpen(false)
                    setSearch('')
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    padding: '9px',
                    border: 'none',
                    borderRadius: '4px',
                    background:
                      country === item.code ? '#1d3760' : '#0d1525',
                    color: '#c0cce0',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                  onMouseEnter={(event) => {
                    event.currentTarget.style.background = '#1a2b46'
                  }}
                  onMouseLeave={(event) => {
                    event.currentTarget.style.background =
                      country === item.code ? '#1d3760' : '#0d1525'
                  }}
                >
                  {getFlag(item.code)} {item.name} (+{item.callingCode})
                </button>
              ))}

              {filteredCountries.length === 0 && (
                <p style={{ color: '#8d9bb1', padding: '8px' }}>
                  No countries found.
                </p>
              )}
            </div>
          )}
        </div>

        <input
          ref={inputRef}
          type="tel"
          value={displayValue}
          onChange={(event) => handleChange(event.target.value)}
          onBlur={() => setTouched(true)}
          placeholder={phonePlaceholder}
          required={required}
          style={{
            ...inputStyle,
            flex: 1,
            width: 0,
            minWidth: 0,
          }}
        />
      </div>

      {touched && value && !valid && (
        <p style={{ color: '#ff8b8b', fontSize: '12px', marginTop: '4px' }}>
          Enter a valid international phone number.
        </p>
      )}
    </div>
  )
}