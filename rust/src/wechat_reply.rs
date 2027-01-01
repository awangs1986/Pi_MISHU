//! Compose existing review and channel decisions; Host owns persistence and effects.
use crate::{
    survey::{self, Member, ReplyReceipt},
    wechat::{self, ChannelAuthority, Delivery, MemberAuthority, Window},
    Fact,
};
pub struct Context<'a> {
    pub original_question: &'a str,
    pub reply_question: &'a str,
    pub original_target: &'a str,
    pub original_epoch: u64,
    pub original_binding_epoch: u64,
    pub current_binding_epoch: u64,
    pub window_id: &'a str,
}
pub struct Routed<'a> {
    pub secretary: Option<&'a str>,
    pub wechat: Option<&'a str>,
}
/// Host supplies verified original association and current durable receipts.
pub fn route_reply<'a>(
    context: &Context<'_>,
    current: &Member<'_>,
    receipt: ReplyReceipt,
    fact: Fact<'a>,
    window: Option<&Window>,
    channel: &ChannelAuthority,
    member: &MemberAuthority,
    now: u64,
    secretary_delivery: Delivery,
    wechat_delivery: Delivery,
) -> Routed<'a> {
    let text = survey::late_reply(
        context.original_question,
        context.reply_question,
        context.original_target,
        context.original_epoch,
        current,
        receipt,
        fact,
    );
    let eligible = wechat::route(
        window,
        channel,
        member,
        context.window_id,
        now,
        secretary_delivery,
        wechat_delivery,
    );
    let same_binding = context.original_binding_epoch != 0
        && context.original_binding_epoch == context.current_binding_epoch;
    Routed {
        secretary: if eligible.secretary { text } else { None },
        wechat: if eligible.wechat && same_binding {
            text
        } else {
            None
        },
    }
}
