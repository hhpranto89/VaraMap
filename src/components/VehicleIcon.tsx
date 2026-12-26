import { Bike, Bus, Car, CarFront, Navigation, Snowflake, TrainFront } from 'lucide-react';

export function VehicleIcon({ id, className = 'h-5 w-5' }: { id: string; className?: string }) {
  switch (id) {
    case 'bus_ac':
      return <Snowflake className={className} aria-hidden="true" />;
    case 'bus_non_ac':
    case 'minibus':
      return <Bus className={className} aria-hidden="true" />;
    case 'metro':
      return <TrainFront className={className} aria-hidden="true" />;
    case 'bike':
      return <Bike className={className} aria-hidden="true" />;
    case 'taxi_car':
      return <Car className={className} aria-hidden="true" />;
    case 'cng':
      return <CarFront className={className} aria-hidden="true" />;
    default:
      return <Navigation className={className} aria-hidden="true" />;
  }
}
