import type { ComponentPropsWithRef } from 'react';
import type { IconName } from '@/lib/icons/names';

export type IconProps = Omit<ComponentPropsWithRef<'span'>, 'children' | 'dangerouslySetInnerHTML'> & { name: IconName };

/** The only place that uses the icon font: `name` accepts nothing the font lacks, which would show as text. */
export function Icon({ name, className, ...rest }: IconProps) {
  return (
    <span className={className ? `material-symbols-outlined ${className}` : 'material-symbols-outlined'} {...rest}>
      {name}
    </span>
  );
}
