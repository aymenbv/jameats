import RestaurantDetailClient from './RestaurantDetailClient'

export function generateStaticParams() {
  return ['rest-shami-1', 'rest-burger-2', 'rest-pizza-3', 'rest-sushi-4', 'rest-coffee-5', '_'].map(
    (id) => ({ id })
  )
}

export default function RestaurantPage() {
  return <RestaurantDetailClient />
}
