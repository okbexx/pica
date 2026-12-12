import { useRef, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Button as B } from '@base-ui/react/button';
import { Input as I } from '@base-ui/react/input';
import { Tooltip as T } from '@base-ui/react/tooltip';
import { Switch as S } from '@base-ui/react/switch';
import { Tabs as TabsRoot } from '@base-ui/react/tabs';
import { Dialog as D } from '@base-ui/react/dialog';
import { Menu as M } from '@base-ui/react/menu';
import { Popover as P } from '@base-ui/react/popover';
import { X } from 'lucide-react';

export function Button(props: ComponentProps<typeof B>) {
  return <B type="button" {...props} />;
}
export function Input(props: ComponentProps<typeof I>) {
  return <I {...props} />;
}
export function Switch({
  value,
  label,
  onChange,
}: {
  value: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <S.Root className="ps-switch" aria-label={label} checked={value} onCheckedChange={onChange}>
      <S.Thumb />
    </S.Root>
  );
}
export function Tabs({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: string[];
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <TabsRoot.Root value={value} onValueChange={(v) => onChange(Number(v))}>
      <TabsRoot.List className="ps-scope" aria-label={label}>
        {items.map((text, i) => (
          <TabsRoot.Tab key={i} value={i}>
            {text}
          </TabsRoot.Tab>
        ))}
      </TabsRoot.List>
    </TabsRoot.Root>
  );
}
export function Tooltip({ title, children }: { title: string; children: ReactElement }) {
  return (
    <T.Root>
      <T.Trigger render={children} delay={450} />
      <T.Portal>
        <T.Positioner className="ui-layer" sideOffset={5} side="top">
          <T.Popup className="ui-tip">{title}</T.Popup>
        </T.Positioner>
      </T.Portal>
    </T.Root>
  );
}
export function Icon({
  title,
  shortcut,
  children,
  ...rest
}: ComponentProps<'button'> & { title: string; shortcut?: string }) {
  return (
    <Tooltip title={shortcut ? `${title}  ${shortcut}` : title}>
      <Button className="icon" aria-label={title} {...rest}>
        {children}
      </Button>
    </Tooltip>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  return (
    <D.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <D.Portal>
        <D.Backdrop className="ui-backdrop" />
        <D.Popup
          ref={popup}
          className="wb-dialog"
          data-overlay=""
          initialFocus={() =>
            popup.current?.querySelector<HTMLElement>(
              'input:not([type=hidden],[aria-hidden=true],[disabled]),textarea:not([disabled])',
            ) ?? true
          }
        >
          <section>
            <header>
              <D.Title render={<strong />}>{title}</D.Title>
              <Icon title="Esc" onClick={close}>
                <X />
              </Icon>
            </header>
            {children}
          </section>
        </D.Popup>
      </D.Portal>
    </D.Root>
  );
}
type PopupProps = { label: string; trigger: ReactNode; children: ReactNode; styleName?: string };
export function Menu({ label, trigger, children, styleName = 'icon' }: PopupProps) {
  return (
    <div className="wb-menu">
      <M.Root>
        <Tooltip title={label}>
          <M.Trigger className={styleName} aria-label={label}>
            {trigger}
          </M.Trigger>
        </Tooltip>
        <M.Portal>
          <M.Positioner className="ui-layer" align="start" sideOffset={5}>
            <M.Popup data-overlay="" className="wb-pop">
              {children}
            </M.Popup>
          </M.Positioner>
        </M.Portal>
      </M.Root>
    </div>
  );
}
export function MenuItem(props: ComponentProps<'button'>) {
  return <M.Item nativeButton disabled={props.disabled} render={<button type="button" {...props} />} />;
}
export function PopoverAction(props: ComponentProps<'button'>) {
  return <P.Close render={<button type="button" {...props} />} />;
}
export function Popover({ label, trigger, children }: PopupProps) {
  return (
    <div className="wb-menu">
      <P.Root>
        <Tooltip title={label}>
          <P.Trigger className="icon" aria-label={label}>
            {trigger}
          </P.Trigger>
        </Tooltip>
        <P.Portal>
          <P.Positioner className="ui-layer" align="end" sideOffset={5}>
            <P.Popup data-overlay="" className="wb-pop" aria-label={label}>
              {children}
            </P.Popup>
          </P.Positioner>
        </P.Portal>
      </P.Root>
    </div>
  );
}
