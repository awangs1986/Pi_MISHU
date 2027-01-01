//! Compose a previously assessed notice with current grant and channel decisions.
use crate::{
    watch::{Grant, Notice, Subscription},
    wechat::{self, ChannelAuthority, Delivery, MemberAuthority, Route, Window},
};
/// Caller supplies a notice produced by `watch::assess` and revalidates the Host grant.
/// This function does not dispatch, unblock, subscribe, or persist receipts.
pub fn route_notice(
    notice: &Notice,
    grant: &Grant,
    current_target: &str,
    subscription: Option<&Subscription<'_>>,
    window: Option<&Window>,
    channel: &ChannelAuthority,
    member: &MemberAuthority,
    window_id: &str,
    now: u64,
    secretary_delivery: Delivery,
    wechat_delivery: Delivery,
) -> Route {
    if !subscription.is_some_and(|s| {
        !s.id.is_empty()
            && s.target == current_target
            && s.target == notice.target
            && s.membership == notice.membership
            && s.until
                .map_or(true, |until| i128::from(until) > i128::from(now))
    }) || !grant.selected
        || !grant.enabled
        || !grant.binding_current
        || grant.membership != notice.membership
    {
        return Route {
            secretary: false,
            wechat: false,
        };
    }
    wechat::route(
        window,
        channel,
        member,
        window_id,
        now,
        secretary_delivery,
        wechat_delivery,
    )
}
