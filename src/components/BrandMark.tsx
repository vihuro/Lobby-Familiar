import React from 'react';

interface BrandMarkProps {
  /** Classes de tamanho (ex.: "w-9 h-9"). */
  className?: string;
  /**
   * auto: azul da marca no tema claro, branco no tema escuro.
   * onDark: sempre branco, para fundos escuros (ex.: barra lateral).
   */
  tone?: 'auto' | 'onDark';
}

/**
 * Logo completo (símbolo + nome), como em public/lobby-familiar-icon.png,
 * mas sem fundo: o texto usa a fonte do app e acompanha o tema claro/escuro.
 */
export const BrandLogo: React.FC<{ markClassName?: string; textClassName?: string }> = ({
  markClassName = 'w-28 h-28',
  textClassName = 'text-2xl',
}) => (
  <div className="inline-flex flex-col items-center gap-2">
    <BrandMark className={markClassName} />
    <span
      className={`${textClassName} font-display font-extrabold uppercase tracking-wide text-brand dark:text-white leading-none`}
    >
      Lobby Familiar
    </span>
  </div>
);

/** Símbolo do Lobby Familiar (casa + escudo + família). */
export const BrandMark: React.FC<BrandMarkProps> = ({ className = 'w-9 h-9', tone = 'auto' }) => {
  if (tone === 'onDark') {
    return (
      <img
        src="/lobby-familiar-icon-white.svg"
        alt="Lobby Familiar"
        className={`${className} object-contain shrink-0`}
      />
    );
  }
  return (
    <>
      <img
        src="/lobby-familiar-icon.svg"
        alt="Lobby Familiar"
        className={`${className} object-contain shrink-0 dark:hidden`}
      />
      <img
        src="/lobby-familiar-icon-white.svg"
        alt=""
        aria-hidden="true"
        className={`${className} object-contain shrink-0 hidden dark:block`}
      />
    </>
  );
};
