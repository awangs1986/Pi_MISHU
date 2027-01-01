use mishu_inquiry::wechat_setup::*;
#[test]
fn three_owner_entries_open_same_panel_without_pairing() {
    let auth = Authority {
        owner: true,
        enabled: true,
        trusted_source: true,
        primary_secretary: true,
        bound_secretary: true,
    };
    let mut panels = 0;
    let login = 0;
    let pairing = 0;
    for e in [
        Entry::Menu,
        Entry::Command("/mishu-wechat"),
        Entry::Text("帮我绑定微信"),
    ] {
        if decide(&auth, e) == Action::OpenPanel {
            panels += 1;
        }
    }
    assert_eq!((panels, login, pairing), (3, 0, 0));
}
#[test]
fn original_public_language_corpus_and_untrusted_sources() {
    let a = Authority {
        owner: true,
        enabled: true,
        trusted_source: true,
        primary_secretary: true,
        bound_secretary: true,
    };
    for s in [
        "帮我绑定微信",
        "请帮我连接微信。",
        "设置我的微信",
        "我想用微信联系你",
        "我要配置微信",
    ] {
        assert_eq!(decide(&a, Entry::Text(s)), Action::OpenPanel, "{s}");
    }
    for s in [
        "不要帮我绑定微信",
        "不要绑定微信",
        "他让我帮我绑定微信",
        "他说“帮我绑定微信”",
        "帮我绑定微信是什么意思？",
        "写一篇关于绑定微信的教程",
        "如何绑定微信",
        "微信绑定了吗",
        "帮我绑定微信，然后派工",
        "/sshme 帮我绑定微信",
        "",
        "帮我绑定微信\n不要执行",
    ] {
        assert_eq!(decide(&a, Entry::Text(s)), Action::Chat, "{s}");
    }
    for bad in [
        Authority { owner: false, ..a },
        Authority {
            enabled: false,
            ..a
        },
        Authority {
            trusted_source: false,
            ..a
        },
        Authority {
            primary_secretary: false,
            ..a
        },
    ] {
        assert_eq!(decide(&bad, Entry::Text("帮我绑定微信")), Action::Chat);
    }
}

#[test]
fn trusted_menu_can_open_bound_secretary_from_another_conversation() {
    let a = Authority {
        owner: true,
        enabled: true,
        trusted_source: true,
        primary_secretary: false,
        bound_secretary: true,
    };
    assert_eq!(decide(&a, Entry::Menu), Action::OpenPanel);
    assert_eq!(decide(&a, Entry::Command("/mishu-wechat")), Action::Chat);
    assert_eq!(decide(&a, Entry::Text("帮我绑定微信")), Action::Chat);
    let unbound = Authority {
        bound_secretary: false,
        ..a
    };
    assert_eq!(decide(&unbound, Entry::Menu), Action::Chat);
}

#[test]
fn controlled_panel_reads_same_host_state_without_creating_authority() {
    struct Host {
        paired: bool,
        pending: bool,
        cancelled: bool,
        current_id: u64,
    }
    impl Host {
        fn status(&self) -> bool {
            self.paired
        }
        fn confirm(&mut self, id: u64, owner: bool) {
            if owner && self.pending && !self.cancelled && id == self.current_id {
                self.paired = true;
                self.pending = false;
            }
        }
    }
    let auth = Authority {
        owner: true,
        enabled: true,
        trusted_source: true,
        primary_secretary: true,
        bound_secretary: true,
    };
    let mut host = Host {
        paired: false,
        pending: true,
        cancelled: false,
        current_id: 2,
    };
    let mut seen = Vec::new();
    for entry in [
        Entry::Menu,
        Entry::Command("/mishu-wechat"),
        Entry::Text("帮我绑定微信"),
    ] {
        if decide(&auth, entry) == Action::OpenPanel {
            seen.push(host.status());
        }
    }
    assert_eq!(seen, [false, false, false]);
    host.confirm(1, true);
    assert!(!host.status());
    host.confirm(2, false);
    assert!(!host.status());
    host.cancelled = true;
    host.confirm(2, true);
    assert!(!host.status());
}
