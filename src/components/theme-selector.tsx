import { Monitor, Moon, Sun } from 'lucide-react'
import { setPreference, useThemePreference, type ThemePreference } from '@/lib/theme'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

const OPTIONS = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
] as const

/** Light, dark or system. Always exactly one is pressed. */
export function ThemeOptions() {
  const preference = useThemePreference()
  return (
    <ToggleGroup
      spacing={0}
      size="sm"
      className="grid w-full grid-cols-3 border border-border"
      aria-label="Theme"
      value={[preference]}
      onValueChange={([next]) => next && setPreference(next as ThemePreference)}
    >
      {OPTIONS.map(({ value, label, Icon }) => (
        <ToggleGroupItem key={value} value={value} className="border-border not-last:border-r">
          <Icon aria-hidden /> {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

/** Header button that opens the options. */
export function ThemeSelector({ className }: { className?: string }) {
  const preference = useThemePreference()
  const { label, Icon } = OPTIONS.find((o) => o.value === preference)!
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" className={className} aria-label={`Theme: ${label}`} title={`Theme: ${label}`} />}>
        <Icon />
      </PopoverTrigger>
      <PopoverContent aria-label="Theme" className="w-72 p-3">
        <ThemeOptions />
      </PopoverContent>
    </Popover>
  )
}
