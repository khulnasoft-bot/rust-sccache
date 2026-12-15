use std::{
    collections::HashMap,
    net::IpAddr,
    time::{Duration, Instant},
};

use tokio::sync::Mutex;

const WINDOW: Duration = Duration::from_secs(60);
const MAX_CLIENTS: usize = 10_000;

#[derive(Clone, Copy)]
struct Bucket {
    started_at: Instant,
    requests: u32,
}

#[derive(Default)]
pub struct RateLimiter {
    clients: Mutex<HashMap<IpAddr, Bucket>>,
}

impl RateLimiter {
    pub async fn allow(&self, client: IpAddr, max_requests: u32) -> bool {
        let now = Instant::now();
        let mut clients = self.clients.lock().await;
        if let Some(bucket) = clients.get_mut(&client) {
            if now.duration_since(bucket.started_at) >= WINDOW {
                *bucket = Bucket {
                    started_at: now,
                    requests: 0,
                };
            }
            if bucket.requests >= max_requests {
                return false;
            }
            bucket.requests += 1;
            return true;
        }

        clients.retain(|_, bucket| now.duration_since(bucket.started_at) < WINDOW);
        if clients.len() >= MAX_CLIENTS {
            return false;
        }
        clients.insert(
            client,
            Bucket {
                started_at: now,
                requests: 1,
            },
        );
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{IpAddr, Ipv4Addr};

    #[tokio::test]
    async fn enforces_limit_per_ip() {
        let limiter = RateLimiter::default();
        let first = IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1));
        let second = IpAddr::V4(Ipv4Addr::new(127, 0, 0, 2));
        assert!(limiter.allow(first, 1).await);
        assert!(!limiter.allow(first, 1).await);
        assert!(limiter.allow(second, 1).await);
    }
}
