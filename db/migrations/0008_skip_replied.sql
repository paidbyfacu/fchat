-- Per automation: skip comments the account already answered, by hand or from another tool.
-- Off by default. When on, right before the private reply the engine reads the comment's
-- replies and drops the run if one of them is from the account.
alter table automations add column if not exists skip_replied boolean not null default false;
