import { Field } from '@/components/Field';
import { USERNAME_HINT } from '@/lib/profile';

interface ProfileFieldsProps {
  displayName: string;
  username: string;
  onDisplayName: (value: string) => void;
  onUsername: (value: string) => void;
  errors: Record<string, string>;
}

/** Nombre visible y @usuario. No se rellenan ni se sugieren a partir del correo o de Google. */
export function ProfileFields({ displayName, username, onDisplayName, onUsername, errors }: ProfileFieldsProps) {
  return (
    <>
      <Field
        label="Nombre"
        placeholder="Como quieres que te vean"
        autoComplete="off"
        required
        maxLength={50}
        value={displayName}
        onChange={(e) => onDisplayName(e.target.value)}
        error={errors['displayName']}
      />
      <Field
        label="Usuario"
        prefix="@"
        hint={USERNAME_HINT}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={20}
        value={username}
        onChange={(e) => onUsername(e.target.value)}
        error={errors['username']}
      />
    </>
  );
}
