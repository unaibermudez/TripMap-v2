import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ButtonLink } from '@/components/Button';
import { HeaderMenu, MenuAction, MenuLink, MenuSeparator } from '@/components/HeaderMenu';
import { Icon } from '@/components/Icon';
import { NEW_TRIP, useNewTripClick } from '@/components/NewTrip';
import { beginSignOut, useAuth, type User } from '@/lib/auth';
import { avatarInitial, currentSection, type HeaderSection } from '@/lib/headerNav';
import { useProviders } from '@/lib/providers';

const EXPLORE = '/#catalogo';
const NAV_LINK =
  'relative flex h-full items-center px-3 text-sm font-medium text-secondary no-underline hover:text-title aria-[current=page]:text-title aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-3 aria-[current=page]:after:-bottom-px aria-[current=page]:after:h-0.5 aria-[current=page]:after:bg-accent';
const AVATAR =
  'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-line bg-raised-2 text-[13px] leading-none font-semibold text-title hover:border-secondary';

function LogoMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 18c4 0 3-6 7-6s3-6 7-6" className="stroke-accent" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="5" cy="18" r="2.2" className="fill-title" />
      <circle cx="19" cy="6" r="2.2" className="fill-title" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2 no-underline">
      <LogoMark />
      <span className={`font-serif text-[21px] leading-none text-title ${compact ? 'hidden md:inline' : ''}`}>TripMap</span>
    </Link>
  );
}

function MainNav({ section, signedIn }: { section: HeaderSection | null; signedIn: boolean }) {
  return (
    <nav aria-label="Principal" className="hidden h-full items-center sm:flex">
      <Link to={EXPLORE} className={NAV_LINK}>
        Explorar
      </Link>
      {signedIn ? (
        <Link to="/mis-viajes" className={NAV_LINK} aria-current={section === 'mis-viajes' ? 'page' : undefined}>
          Mis viajes
        </Link>
      ) : null}
    </nav>
  );
}

interface AccountMenuProps {
  user: User;
  section: HeaderSection | null;
  withExtras: boolean;
  buttonClassName?: string;
  menuClassName?: string;
}

function AccountMenu({ user, section, withExtras, buttonClassName = AVATAR, menuClassName = '' }: AccountMenuProps) {
  const navigate = useNavigate();
  const newTrip = useNewTripClick();
  return (
    <HeaderMenu
      buttonLabel="Cuenta"
      buttonClassName={buttonClassName}
      menuClassName={menuClassName}
      button={avatarInitial(user.email)}
      heading={
        <>
          <div className="text-[13px] text-muted">Sesión iniciada como</div>
          <div className="truncate text-sm font-medium text-title">{user.email}</div>
        </>
      }
    >
      {withExtras ? (
        <>
          <MenuLink to={EXPLORE} className="sm:hidden">
            <Icon name="compass" />
            Explorar
          </MenuLink>
          <MenuLink to={NEW_TRIP} onClick={newTrip} className="sm:hidden">
            <Icon name="plus" />
            Nuevo viaje
          </MenuLink>
          <MenuSeparator className="sm:hidden" />
        </>
      ) : null}
      <MenuLink to="/mis-viajes" aria-current={section === 'mis-viajes' ? 'page' : undefined}>
        <Icon name="map" />
        Mis viajes
      </MenuLink>
      {user.username ? (
        <MenuLink to={`/u/${user.username}`}>
          <Icon name="user" />
          Mi perfil
        </MenuLink>
      ) : null}
      <MenuLink to="/editar-perfil">
        <Icon name="user" />
        Editar perfil
      </MenuLink>
      <MenuLink to="/mi-cuenta">
        <Icon name="user" />
        Mi cuenta
      </MenuLink>
      {user.roles.includes('ADMIN') ? (
        <MenuLink to="/admin">
          <Icon name="shield" />
          Administración
        </MenuLink>
      ) : null}
      <MenuSeparator />
      <MenuAction
        onClick={async () => {
          // La sesión se cierra en el loader de la portada, cuando la navegación llega: si el editor
          // tiene cambios sin guardar la frena y, hasta que se confirme, la sesión sigue abierta.
          beginSignOut();
          await navigate('/', { replace: true });
        }}
      >
        <Icon name="out" />
        Salir
      </MenuAction>
    </HeaderMenu>
  );
}

function GuestControls() {
  const registration = useProviders()?.registration === true;
  return (
    <>
      <ButtonLink to="/login" variant="ghost" size="sm">
        Entrar
      </ButtonLink>
      {registration && (
        <div className="hidden sm:block">
          <ButtonLink to="/registro" variant="primary" size="sm">
            Crear cuenta
          </ButtonLink>
        </div>
      )}
      <HeaderMenu
        className="sm:hidden"
        buttonLabel="Menú"
        buttonClassName="inline-flex size-8 cursor-pointer items-center justify-center rounded-sm text-body hover:bg-raised hover:text-title"
        button={<Icon name="menu" size={20} />}
      >
        <MenuLink to={EXPLORE}>
          <Icon name="compass" />
          Explorar
        </MenuLink>
        {registration && (
          <MenuLink to="/registro">
            <Icon name="user" />
            Crear cuenta
          </MenuLink>
        )}
      </HeaderMenu>
    </>
  );
}

/** En el visor, todo se toca en 44 px y el menú no se sale de una ventana baja. */
const VIEWER_MENU = 'max-h-[calc(100dvh-5rem)] overflow-y-auto [&_[role=menuitem]]:h-11';
// El tope es el hueco de la barra, de 52 px: con la letra agrandada, `size-11` se saldría. Y
// `flex`, no `inline-flex`: en línea, el interlineado agrandado lo empujaría hacia abajo.
const VIEWER_BUTTON = 'flex size-11 max-h-[50px] max-w-[50px] shrink-0 cursor-pointer items-center justify-center rounded-full';

/** El logo del buscador del visor: el menú con la navegación de la cabecera. */
export function ViewerMenu() {
  const signedIn = useAuth((s) => s.status === 'authenticated' && s.user !== null);
  const registration = useProviders()?.registration === true;
  const newTrip = useNewTripClick();
  return (
    <HeaderMenu
      buttonLabel="Menú de TripMap"
      buttonClassName={VIEWER_BUTTON}
      button={<LogoMark />}
      align="left"
      menuClassName={VIEWER_MENU}
    >
      <MenuLink to="/">
        <Icon name="map" />
        Inicio
      </MenuLink>
      <MenuLink to={EXPLORE}>
        <Icon name="compass" />
        Explorar
      </MenuLink>
      {signedIn ? (
        <MenuLink to={NEW_TRIP} onClick={newTrip}>
          <Icon name="plus" />
          Nuevo viaje
        </MenuLink>
      ) : registration ? (
        <MenuLink to="/registro">
          <Icon name="user" />
          Crear cuenta
        </MenuLink>
      ) : null}
    </HeaderMenu>
  );
}

/** La cuenta en el visor: «Entrar» o el menú del avatar. `guestClassName` viste «Entrar» sobre el mapa. */
export function ViewerAccount({ guestClassName = '' }: { guestClassName?: string } = {}) {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  if (status === 'unknown') return <div aria-hidden="true" className="h-11 w-16 shrink-0" />;
  if (status === 'authenticated' && user !== null) {
    return (
      <AccountMenu
        user={user}
        section={null}
        withExtras={false}
        buttonClassName={`${VIEWER_BUTTON} border border-line bg-raised-2 text-[15px] font-semibold text-title`}
        menuClassName={VIEWER_MENU}
      />
    );
  }
  return (
    <Link to="/login" className={`flex h-11 max-h-[50px] shrink-0 items-center rounded-full px-3 text-[15px] font-semibold text-title no-underline ${guestClassName}`}>
      Entrar
    </Link>
  );
}

interface SiteHeaderProps {
  /** Sustituye a la navegación principal (el editor pone aquí la ruta y el estado). */
  center?: ReactNode;
  /** Sustituye a «Nuevo viaje» (el editor pone aquí Ver y Compartir). */
  actions?: ReactNode;
}

/** Cabecera de todas las páginas menos el visor del viaje, que lleva `ViewerMenu` y `ViewerAccount`. Mide 56 px. */
export function SiteHeader({ center, actions }: SiteHeaderProps = {}) {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const { pathname } = useLocation();
  const section = currentSection(pathname);
  const newTrip = useNewTripClick();
  const signedIn = status === 'authenticated' && user !== null;

  return (
    <header className={`relative z-20 flex h-14 shrink-0 items-center ${center === undefined ? 'gap-3' : 'gap-2'} border-b border-hairline bg-basalt px-4 sm:gap-5 sm:px-6`}>
      <Logo compact={center !== undefined} />
      {center === undefined ? <MainNav section={section} signedIn={signedIn} /> : <div className="flex min-w-0 flex-1 items-center">{center}</div>}
      {center === undefined ? <div className="flex-1" /> : null}
      <div className="flex shrink-0 items-center gap-2">
        {status === 'unknown' ? (
          // El hueco que ocupará la sesión, para que la barra no salte al saberla.
          <div aria-hidden="true" className="h-8 w-24 sm:w-48" />
        ) : signedIn ? (
          <>
            {actions ?? (
              <div className="hidden sm:block">
                <ButtonLink to={NEW_TRIP} onClick={newTrip} variant="secondary" size="sm">
                  <Icon name="plus" />
                  Nuevo viaje
                </ButtonLink>
              </div>
            )}
            <AccountMenu user={user} section={section} withExtras={actions === undefined} />
          </>
        ) : (
          <GuestControls />
        )}
      </div>
    </header>
  );
}

/** Página con cabecera y desplazamiento propio (el `body` no se desplaza). */
export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <SiteHeader />
      {children}
    </div>
  );
}
