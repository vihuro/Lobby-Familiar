import React from 'react';
import {
  ArrowDownLeft,
  Car,
  CreditCard,
  GraduationCap,
  HeartPulse,
  Home,
  Landmark,
  Repeat,
  ShoppingBag,
  Tag,
  Utensils,
} from 'lucide-react';
import {
  classifySpendingType,
  SpendingTypeId,
  SpendingTypeMeta,
} from '../utils/spendingTypes';

interface SpendingTypeLabelProps {
  type?: SpendingTypeMeta;
  cat?: string;
  desc?: string;
  via?: string;
  tipo?: string;
  obs?: string;
  compact?: boolean;
  className?: string;
}

export const SpendingTypeIcon: React.FC<{
  id: SpendingTypeId;
  className?: string;
}> = ({ id, className = 'w-3.5 h-3.5 shrink-0' }) => {
  switch (id) {
    case 'alimentacao':
      return <Utensils className={className} />;
    case 'cuidado_bem_estar':
      return <HeartPulse className={className} />;
    case 'moradia':
      return <Home className={className} />;
    case 'assinaturas':
      return <Repeat className={className} />;
    case 'transporte':
      return <Car className={className} />;
    case 'educacao':
      return <GraduationCap className={className} />;
    case 'compras_lazer':
      return <ShoppingBag className={className} />;
    case 'impostos_financeiro':
      return <Landmark className={className} />;
    case 'cartao':
      return <CreditCard className={className} />;
    case 'receita':
      return <ArrowDownLeft className={className} />;
    default:
      return <Tag className={className} />;
  }
};

export const SpendingTypeLabel: React.FC<SpendingTypeLabelProps> = ({
  type,
  cat,
  desc,
  via,
  tipo,
  obs,
  compact = false,
  className = '',
}) => {
  const resolved =
    type || classifySpendingType({ cat, desc, via, tipo, obs });

  return (
    <span
      className={`inline-flex items-center gap-1 font-medium ${resolved.textClass} ${className}`}
      title={`Tipo de gasto: ${resolved.label}`}
    >
      <SpendingTypeIcon id={resolved.id} className="w-3 h-3 shrink-0" />
      <span className="truncate">
        {compact ? resolved.shortLabel : resolved.label}
      </span>
    </span>
  );
};
