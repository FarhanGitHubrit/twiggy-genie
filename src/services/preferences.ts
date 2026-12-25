import type { DatabaseSync } from 'node:sqlite';

export function preferences(db:DatabaseSync,user:number) {
  // Count separate purchases, regardless of portions or lines from the same restaurant.
  const rows=db.prepare(`WITH purchases AS (
    SELECT i.dish_id,i.restaurant_id,o.id,o.created_at
    FROM orders o JOIN order_items i ON i.order_id=o.id AND i.user_id=o.user_id
    WHERE o.user_id=? AND o.status!='CANCELLED'
      AND NOT EXISTS (SELECT 1 FROM group_orders g WHERE g.order_id=o.id)
  ), venues AS (
    SELECT restaurant_id,count(DISTINCT id) visits FROM purchases GROUP BY restaurant_id
  )
  SELECT dish_id,restaurant_id,count(DISTINCT id) frequency,visits,
         max(created_at) recent,max(id) last_id
  FROM purchases JOIN venues USING(restaurant_id)
  GROUP BY dish_id,restaurant_id
  ORDER BY frequency DESC,visits DESC,recent DESC,last_id DESC,dish_id`).all(user);
  return rows.map(r=>({dish:String(r.dish_id),restaurant:String(r.restaurant_id),
    frequency:Number(r.frequency),visits:Number(r.visits),recent:Number(r.recent),order:Number(r.last_id)}));
}
