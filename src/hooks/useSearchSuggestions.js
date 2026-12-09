import { useId, useState } from 'react'

export const normalizeSearch = (value) => String(value ?? '').normalize('NFKC')
  .replace(/ك/g, 'ک').replace(/[يى]/g, 'ی').trim().toLocaleLowerCase('fa')

export function useSearchSuggestions(open, count, setOpen) {
  const id = useId()
  const [index, setIndex] = useState(-1)
  const active = open && index >= 0 && index < count ? index : -1
  const option = (i) => ({
    id: `${id}-${i}`, role: 'option', 'aria-selected': active === i, tabIndex: -1,
  })
  return {
    active, reset: () => setIndex(-1), option,
    popup: { id, role: 'listbox', 'aria-label': 'پیشنهادهای جستجو' },
    input: {
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': open,
      'aria-controls': open ? id : undefined,
      'aria-activedescendant': active >= 0 ? option(active).id : undefined,
      onKeyDown(event) {
        if (event.key === 'Escape' || event.key === 'Tab') {
          setOpen(false)
          setIndex(-1)
        } else if (count && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
          event.preventDefault()
          setOpen(true)
          const step = event.key === 'ArrowDown' ? 1 : -1
          const next = active < 0 ? (step > 0 ? 0 : count - 1) : (active + step + count) % count
          setIndex(next)
          requestAnimationFrame(() => document.getElementById(option(next).id)?.scrollIntoView({ block: 'nearest' }))
        }
      },
    },
  }
}
