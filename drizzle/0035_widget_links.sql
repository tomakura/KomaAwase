CREATE TABLE `widget_links` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`code` text,
	`expires_at` integer,
	`linked_at` integer,
	`last_used_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `widget_links_code_idx` ON `widget_links` (`code`);--> statement-breakpoint
CREATE INDEX `widget_links_user_idx` ON `widget_links` (`user_id`);